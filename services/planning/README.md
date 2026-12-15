# SupplySphere MRP Planning Engine

Assessment 05 implementation for SupplySphere Project 15.

## Capabilities

- Multi-level bill-of-materials explosion.
- Shared inventory netting across competing work orders.
- Existing reservation deduction.
- Time-phased scheduled receipts.
- Safety stock requirements.
- Lot-for-lot, fixed-lot and order-multiple sizing.
- Lead-time offset and late-order identification.
- Make/buy planned-order generation.
- BOM cycle and invalid-reference detection.
- Deterministic allocation ordering.

## Run tests

From this directory:

    python -m unittest discover -s tests -v

## Run sample plan

    python -m supplysphere_mrp.sample

## Planning model

All planning quantities are expressed in the item's base unit. Day zero is the
planning start date. Demand is prioritized by earliest due day, then descending
priority, then order identifier. Inventory is allocated from a shared pool and
cannot be allocated twice.

This assessment provides the deterministic planning domain engine. The
FastAPI transport and operations analytics endpoints are implemented in
Assessment 06.