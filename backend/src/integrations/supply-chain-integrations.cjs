"use strict";

const crypto = require("node:crypto");

class IntegrationError extends Error {
  constructor(message, code, status = 400) {
    super(message);
    this.name = "IntegrationError";
    this.code = code;
    this.status = status;
  }
}

const PROVIDERS = Object.freeze([
  "erp",
  "mes",
  "wms",
  "supplier"
]);

const DIRECTIONS = Object.freeze([
  "inbound",
  "outbound"
]);

const STATUSES = Object.freeze([
  "queued",
  "processing",
  "retry_wait",
  "delivered",
  "dead_letter",
  "rejected"
]);

function requiredString(value, field) {
  if (typeof value !== "string" || !value.trim()) {
    throw new IntegrationError(
      `${field} is required.`,
      "INVALID_INPUT"
    );
  }

  return value.trim();
}

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    throw new IntegrationError(
      "Payload must be JSON serializable.",
      "INVALID_PAYLOAD"
    );
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function validPayload(payload) {
  if (
    payload === null ||
    typeof payload !== "object" ||
    Array.isArray(payload)
  ) {
    throw new IntegrationError(
      "Payload must be a JSON object.",
      "INVALID_PAYLOAD"
    );
  }

  const serialized = safeJson(payload);

  if (Buffer.byteLength(serialized, "utf8") > 1024 * 1024) {
    throw new IntegrationError(
      "Payload exceeds the 1 MB limit.",
      "PAYLOAD_TOO_LARGE"
    );
  }

  return clone(payload);
}

function fingerprint(value) {
  return crypto
    .createHash("sha256")
    .update(safeJson(value))
    .digest("hex");
}

function signature(secret, body) {
  return crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex");
}

function verifySignature(secret, body, supplied) {
  if (
    typeof supplied !== "string" ||
    !/^[a-f0-9]{64}$/i.test(supplied)
  ) {
    return false;
  }

  const expected = Buffer.from(signature(secret, body), "hex");
  const actual = Buffer.from(supplied, "hex");

  return (
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual)
  );
}

class SupplyChainIntegrationEngine {
  constructor(options = {}) {
    this.clock = options.clock || (() => Date.now());
    this.maxAttempts = options.maxAttempts ?? 4;
    this.baseDelayMs = options.baseDelayMs ?? 1000;
    this.maxDelayMs = options.maxDelayMs ?? 60000;

    if (
      !Number.isInteger(this.maxAttempts) ||
      this.maxAttempts < 1 ||
      !Number.isFinite(this.baseDelayMs) ||
      this.baseDelayMs < 0 ||
      !Number.isFinite(this.maxDelayMs) ||
      this.maxDelayMs < this.baseDelayMs
    ) {
      throw new IntegrationError(
        "Invalid retry configuration.",
        "INVALID_CONFIGURATION"
      );
    }

    this.providers = new Map();
    this.messages = new Map();
    this.idempotency = new Map();
    this.audit = [];
    this.deadLetters = [];
    this.sequence = 0;
  }

  registerProvider({
    tenantId,
    provider,
    secret,
    adapter
  }) {
    tenantId = requiredString(tenantId, "tenantId");

    if (!PROVIDERS.includes(provider)) {
      throw new IntegrationError(
        "Unsupported integration provider.",
        "UNSUPPORTED_PROVIDER"
      );
    }

    secret = requiredString(secret, "secret");

    if (secret.length < 16) {
      throw new IntegrationError(
        "Provider secret must contain at least 16 characters.",
        "WEAK_SECRET"
      );
    }

    if (!adapter || typeof adapter.send !== "function") {
      throw new IntegrationError(
        "Provider adapter must implement send().",
        "INVALID_ADAPTER"
      );
    }

    const key = `${tenantId}:${provider}`;

    this.providers.set(key, {
      tenantId,
      provider,
      secret,
      adapter
    });

    this.recordAudit({
      tenantId,
      provider,
      action: "provider_registered"
    });

    return {
      tenantId,
      provider,
      registered: true
    };
  }

  getProvider(tenantId, provider) {
    const item = this.providers.get(`${tenantId}:${provider}`);

    if (!item) {
      throw new IntegrationError(
        "Integration provider is not registered for this tenant.",
        "PROVIDER_NOT_FOUND",
        404
      );
    }

    return item;
  }

  recordAudit(entry) {
    this.audit.push({
      id: `audit-${++this.sequence}`,
      timestamp: this.clock(),
      ...clone(entry)
    });
  }

  getIdempotencyKey(tenantId, direction, key) {
    return `${tenantId}:${direction}:${key}`;
  }

  enqueueOutbound({
    tenantId,
    provider,
    eventType,
    idempotencyKey,
    payload
  }) {
    tenantId = requiredString(tenantId, "tenantId");
    eventType = requiredString(eventType, "eventType");
    idempotencyKey = requiredString(
      idempotencyKey,
      "idempotencyKey"
    );

    this.getProvider(tenantId, provider);

    const normalizedPayload = validPayload(payload);

    const operation = {
      tenantId,
      provider,
      eventType,
      payload: normalizedPayload
    };

    const digest = fingerprint(operation);
    const key = this.getIdempotencyKey(
      tenantId,
      "outbound",
      idempotencyKey
    );

    if (this.idempotency.has(key)) {
      const existing = this.idempotency.get(key);

      if (existing.fingerprint !== digest) {
        throw new IntegrationError(
          "Idempotency key was reused with different content.",
          "IDEMPOTENCY_CONFLICT",
          409
        );
      }

      return clone(this.messages.get(existing.messageId));
    }

    const message = {
      id: `integration-${crypto.randomUUID()}`,
      tenantId,
      provider,
      direction: "outbound",
      eventType,
      idempotencyKey,
      payload: normalizedPayload,
      status: "queued",
      attempts: 0,
      nextAttemptAt: this.clock(),
      createdAt: this.clock(),
      updatedAt: this.clock(),
      lastError: null,
      deliveredAt: null
    };

    this.messages.set(message.id, message);

    this.idempotency.set(key, {
      fingerprint: digest,
      messageId: message.id
    });

    this.recordAudit({
      tenantId,
      provider,
      messageId: message.id,
      action: "outbound_queued"
    });

    return clone(message);
  }

  receiveInbound({
    tenantId,
    provider,
    eventType,
    idempotencyKey,
    payload,
    signature: suppliedSignature
  }) {
    tenantId = requiredString(tenantId, "tenantId");
    eventType = requiredString(eventType, "eventType");
    idempotencyKey = requiredString(
      idempotencyKey,
      "idempotencyKey"
    );

    const registered = this.getProvider(tenantId, provider);
    const normalizedPayload = validPayload(payload);
    const body = safeJson(normalizedPayload);

    if (
      !verifySignature(
        registered.secret,
        body,
        suppliedSignature
      )
    ) {
      this.recordAudit({
        tenantId,
        provider,
        action: "inbound_signature_rejected"
      });

      throw new IntegrationError(
        "Inbound signature verification failed.",
        "INVALID_SIGNATURE",
        401
      );
    }

    const operation = {
      tenantId,
      provider,
      eventType,
      payload: normalizedPayload
    };

    const digest = fingerprint(operation);
    const key = this.getIdempotencyKey(
      tenantId,
      "inbound",
      idempotencyKey
    );

    if (this.idempotency.has(key)) {
      const existing = this.idempotency.get(key);

      if (existing.fingerprint !== digest) {
        throw new IntegrationError(
          "Inbound idempotency key conflicts with previous content.",
          "IDEMPOTENCY_CONFLICT",
          409
        );
      }

      return {
        duplicate: true,
        message: clone(this.messages.get(existing.messageId))
      };
    }

    const message = {
      id: `integration-${crypto.randomUUID()}`,
      tenantId,
      provider,
      direction: "inbound",
      eventType,
      idempotencyKey,
      payload: normalizedPayload,
      status: "delivered",
      attempts: 1,
      nextAttemptAt: null,
      createdAt: this.clock(),
      updatedAt: this.clock(),
      lastError: null,
      deliveredAt: this.clock()
    };

    this.messages.set(message.id, message);

    this.idempotency.set(key, {
      fingerprint: digest,
      messageId: message.id
    });

    this.recordAudit({
      tenantId,
      provider,
      messageId: message.id,
      action: "inbound_accepted"
    });

    return {
      duplicate: false,
      message: clone(message)
    };
  }

  getMessage(tenantId, messageId) {
    tenantId = requiredString(tenantId, "tenantId");

    const message = this.messages.get(messageId);

    if (!message || message.tenantId !== tenantId) {
      throw new IntegrationError(
        "Integration message not found.",
        "MESSAGE_NOT_FOUND",
        404
      );
    }

    return clone(message);
  }

  listMessages(tenantId, filters = {}) {
    tenantId = requiredString(tenantId, "tenantId");

    return Array.from(this.messages.values())
      .filter(message => message.tenantId === tenantId)
      .filter(message =>
        !filters.provider || message.provider === filters.provider
      )
      .filter(message =>
        !filters.status || message.status === filters.status
      )
      .filter(message =>
        !filters.direction ||
        message.direction === filters.direction
      )
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(clone);
  }

  calculateRetryDelay(attempt) {
    return Math.min(
      this.baseDelayMs * (2 ** Math.max(0, attempt - 1)),
      this.maxDelayMs
    );
  }

  async processMessage(tenantId, messageId) {
    const message = this.messages.get(messageId);

    if (!message || message.tenantId !== tenantId) {
      throw new IntegrationError(
        "Integration message not found.",
        "MESSAGE_NOT_FOUND",
        404
      );
    }

    if (message.direction !== "outbound") {
      throw new IntegrationError(
        "Only outbound messages can be processed.",
        "INVALID_DIRECTION"
      );
    }

    if (
      message.status === "delivered" ||
      message.status === "dead_letter"
    ) {
      return clone(message);
    }

    if (message.status === "processing") {
      throw new IntegrationError(
        "Message is already being processed.",
        "MESSAGE_BUSY",
        409
      );
    }

    if (message.nextAttemptAt > this.clock()) {
      return clone(message);
    }

    const registered = this.getProvider(
      tenantId,
      message.provider
    );

    message.status = "processing";
    message.updatedAt = this.clock();
    message.attempts += 1;

    this.recordAudit({
      tenantId,
      provider: message.provider,
      messageId,
      action: "outbound_attempt_started",
      attempt: message.attempts
    });

    try {
      const result = await registered.adapter.send({
        messageId: message.id,
        tenantId: message.tenantId,
        eventType: message.eventType,
        payload: clone(message.payload),
        attempt: message.attempts
      });

      message.status = "delivered";
      message.deliveredAt = this.clock();
      message.updatedAt = this.clock();
      message.nextAttemptAt = null;
      message.lastError = null;
      message.providerResponse = result ?? null;

      this.recordAudit({
        tenantId,
        provider: message.provider,
        messageId,
        action: "outbound_delivered"
      });
    } catch (error) {
      const safeError = String(
        error && error.message ? error.message : "Provider failure"
      ).slice(0, 300);

      message.lastError = safeError;
      message.updatedAt = this.clock();

      if (message.attempts >= this.maxAttempts) {
        message.status = "dead_letter";
        message.nextAttemptAt = null;

        this.deadLetters.push({
          messageId: message.id,
          tenantId: message.tenantId,
          provider: message.provider,
          attempts: message.attempts,
          error: safeError,
          createdAt: this.clock()
        });

        this.recordAudit({
          tenantId,
          provider: message.provider,
          messageId,
          action: "outbound_dead_lettered",
          attempts: message.attempts
        });
      } else {
        message.status = "retry_wait";
        message.nextAttemptAt =
          this.clock() + this.calculateRetryDelay(message.attempts);

        this.recordAudit({
          tenantId,
          provider: message.provider,
          messageId,
          action: "outbound_retry_scheduled",
          attempts: message.attempts,
          nextAttemptAt: message.nextAttemptAt
        });
      }
    }

    return clone(message);
  }

  async processDue(tenantId, options = {}) {
    tenantId = requiredString(tenantId, "tenantId");

    const limit = options.limit ?? 50;

    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new IntegrationError(
        "Processing limit must be between 1 and 500.",
        "INVALID_LIMIT"
      );
    }

    const due = Array.from(this.messages.values())
      .filter(message =>
        message.tenantId === tenantId &&
        message.direction === "outbound" &&
        ["queued", "retry_wait"].includes(message.status) &&
        message.nextAttemptAt <= this.clock()
      )
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(0, limit);

    const results = [];

    for (const message of due) {
      results.push(
        await this.processMessage(tenantId, message.id)
      );
    }

    return results;
  }

  getDeadLetters(tenantId) {
    tenantId = requiredString(tenantId, "tenantId");

    return this.deadLetters
      .filter(item => item.tenantId === tenantId)
      .map(clone);
  }

  retryDeadLetter(tenantId, messageId) {
    tenantId = requiredString(tenantId, "tenantId");

    const message = this.messages.get(messageId);

    if (!message || message.tenantId !== tenantId) {
      throw new IntegrationError(
        "Integration message not found.",
        "MESSAGE_NOT_FOUND",
        404
      );
    }

    if (message.status !== "dead_letter") {
      throw new IntegrationError(
        "Only dead-letter messages can be manually retried.",
        "INVALID_MESSAGE_STATUS",
        409
      );
    }

    message.status = "queued";
    message.attempts = 0;
    message.lastError = null;
    message.nextAttemptAt = this.clock();
    message.updatedAt = this.clock();

    this.deadLetters = this.deadLetters.filter(
      item => item.messageId !== messageId
    );

    this.recordAudit({
      tenantId,
      provider: message.provider,
      messageId,
      action: "dead_letter_manual_retry"
    });

    return clone(message);
  }

  getAudit(tenantId, options = {}) {
    tenantId = requiredString(tenantId, "tenantId");

    return this.audit
      .filter(item => item.tenantId === tenantId)
      .filter(item =>
        !options.provider || item.provider === options.provider
      )
      .map(clone);
  }

  health() {
    const counts = {};

    for (const status of STATUSES) {
      counts[status] = 0;
    }

    for (const message of this.messages.values()) {
      counts[message.status] += 1;
    }

    return {
      status: "healthy",
      providersRegistered: this.providers.size,
      messages: this.messages.size,
      deadLetters: this.deadLetters.length,
      counts
    };
  }
}

module.exports = {
  SupplyChainIntegrationEngine,
  IntegrationError,
  PROVIDERS,
  DIRECTIONS,
  STATUSES,
  signature
};