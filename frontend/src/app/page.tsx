"use client";

import { useMemo, useState } from "react";

const navigation = [
  "Overview",
  "Procurement",
  "Suppliers",
  "Warehouse",
  "Inventory",
  "Production",
  "Work Orders",
  "Quality",
  "Dispatch"
];

const metrics = [
  { label: "Open Purchase Orders", value: "24", change: "+4 this week", icon: "PO" },
  { label: "Inventory SKUs", value: "1,284", change: "18 below reorder level", icon: "IN" },
  { label: "Active Work Orders", value: "38", change: "12 due this week", icon: "WO" },
  { label: "Quality Pass Rate", value: "96.8%", change: "+1.2% this month", icon: "QA" }
];

const purchaseOrders = [
  { id: "PO-2026-1042", supplier: "Apex Industrial Components", date: "15 Dec 2026", amount: "₹2,48,000", status: "Awaiting Receipt" },
  { id: "PO-2026-1041", supplier: "Metro Steel & Alloys", date: "14 Dec 2026", amount: "₹1,86,500", status: "Approved" },
  { id: "PO-2026-1040", supplier: "Precision Fasteners Ltd.", date: "13 Dec 2026", amount: "₹76,200", status: "In Transit" },
  { id: "PO-2026-1039", supplier: "National Polymer Works", date: "12 Dec 2026", amount: "₹3,12,000", status: "Draft" }
];

const workOrders = [
  { id: "WO-2026-0281", product: "Industrial Pump Assembly", progress: 78, due: "16 Dec 2026", status: "In Progress" },
  { id: "WO-2026-0280", product: "Hydraulic Valve Unit", progress: 52, due: "17 Dec 2026", status: "In Progress" },
  { id: "WO-2026-0279", product: "Motor Housing Series B", progress: 100, due: "15 Dec 2026", status: "Completed" }
];

const inventory = [
  { name: "Stainless Steel Sheet", sku: "RM-001", quantity: 420, unit: "sheets", level: 200, warehouse: "Central Warehouse" },
  { name: "Copper Wire 2mm", sku: "RM-014", quantity: 85, unit: "kg", level: 100, warehouse: "Raw Materials Store" },
  { name: "Industrial Bearings", sku: "RM-027", quantity: 310, unit: "units", level: 150, warehouse: "Central Warehouse" },
  { name: "Aluminium Rod 12mm", sku: "RM-032", quantity: 42, unit: "rods", level: 80, warehouse: "Raw Materials Store" }
];

const roleOptions = [
  "Procurement Officer",
  "Supplier",
  "Warehouse Operator",
  "Production Planner",
  "Quality Inspector",
  "Finance Officer"
];

export default function Home() {
  const [active, setActive] = useState("Overview");
  const [role, setRole] = useState(roleOptions[0]);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [showOrderForm, setShowOrderForm] = useState(false);

  const filteredOrders = useMemo(
    () => purchaseOrders.filter(order =>
      `${order.id} ${order.supplier} ${order.status}`.toLowerCase().includes(search.toLowerCase())
    ),
    [search]
  );

  function createDemoOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowOrderForm(false);
    setNotice("Demo purchase order captured locally. No backend record was created.");
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">S</div>
          <div>
            <div className="brand-name">SupplySphere</div>
            <div className="brand-caption">MANUFACTURING CLOUD</div>
          </div>
        </div>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="navigation" aria-label="Main navigation">
          {navigation.map((item, index) => (
            <button
              key={item}
              className={`nav-item ${active === item ? "active" : ""}`}
              onClick={() => {
                setActive(item);
                setNotice("");
              }}
              type="button"
            >
              <span className="nav-icon">{["⌂", "▤", "♙", "▦", "◫", "⚙", "▣", "✓", "⇢"][index]}</span>
              <span>{item}</span>
              {item === "Inventory" && <span className="nav-count">2</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon">?</div>
            <strong>Need assistance?</strong>
            <span>Contact your workspace administrator.</span>
          </div>
          <div className="user-profile">
            <div className="avatar">AD</div>
            <div className="user-details">
              <strong>Alex Morgan</strong>
              <span>Operations Team</span>
            </div>
            <span className="profile-menu">•••</span>
          </div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">SupplySphere <span>/</span> {active}</div>
          <div className="topbar-actions">
            <span className="demo-badge"><i /> DEMO ENVIRONMENT</span>
            <label className="role-select">
              <span>Role</span>
              <select value={role} onChange={event => setRole(event.target.value)} aria-label="Select demo role">
                {roleOptions.map(option => <option key={option}>{option}</option>)}
              </select>
            </label>
            <button className="notification-button" type="button" aria-label="Notifications" onClick={() => setNotice("You are viewing sample notifications.")}>♧</button>
          </div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">MONDAY, 15 DECEMBER 2026</div>
              <h1>{active === "Overview" ? "Operations Overview" : active}</h1>
              <p>Monitor your supply chain, production and quality operations.</p>
            </div>
            <div className="heading-actions">
              <button className="button button-secondary" type="button" onClick={() => setNotice("Dashboard refreshed using demonstration data.")}>↻ Refresh</button>
              <button className="button button-primary" type="button" onClick={() => setShowOrderForm(true)}>＋ New Purchase Order</button>
            </div>
          </div>

          <div className="demo-notice">
            <span className="notice-symbol">i</span>
            <span><strong>Demonstration mode:</strong> These are illustrative records. Changes are local to this browser and are not saved to a backend.</span>
            <button type="button" onClick={() => setNotice("Backend integration is scheduled for the subsequent API assessment.")}>Learn more</button>
          </div>

          {notice && <div className="toast" role="status">{notice}<button type="button" onClick={() => setNotice("")}>×</button></div>}

          {active === "Overview" && (
            <>
              <section className="metrics-grid" aria-label="Key performance indicators">
                {metrics.map(metric => (
                  <article className="metric-card" key={metric.label}>
                    <div className="metric-top">
                      <span>{metric.label}</span>
                      <span className="metric-icon">{metric.icon}</span>
                    </div>
                    <div className="metric-value">{metric.value}</div>
                    <div className="metric-change">{metric.change}</div>
                  </article>
                ))}
              </section>

              <section className="dashboard-grid">
                <article className="panel orders-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Recent Purchase Orders</h2>
                      <p>Latest procurement activity</p>
                    </div>
                    <button className="text-button" type="button" onClick={() => setActive("Procurement")}>View all →</button>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>ORDER ID</th><th>SUPPLIER</th><th>ORDER DATE</th><th>AMOUNT</th><th>STATUS</th></tr>
                      </thead>
                      <tbody>
                        {purchaseOrders.slice(0, 4).map(order => (
                          <tr key={order.id}>
                            <td className="table-id">{order.id}</td>
                            <td>{order.supplier}</td>
                            <td>{order.date}</td>
                            <td className="amount">{order.amount}</td>
                            <td><span className={`status status-${order.status.toLowerCase().replaceAll(" ", "-")}`}>{order.status}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </article>

                <article className="panel inventory-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Inventory Alerts</h2>
                      <p>Items requiring attention</p>
                    </div>
                    <button className="text-button" type="button" onClick={() => setActive("Inventory")}>View all →</button>
                  </div>
                  <div className="alert-list">
                    {inventory.filter(item => item.quantity < item.level).map(item => (
                      <div className="alert-item" key={item.sku}>
                        <div className="alert-icon">!</div>
                        <div className="alert-details">
                          <strong>{item.name}</strong>
                          <span>{item.sku} · {item.warehouse}</span>
                        </div>
                        <div className="alert-quantity"><strong>{item.quantity}</strong><span>{item.unit} left</span></div>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="panel work-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Production Work Orders</h2>
                      <p>Current shop-floor progress</p>
                    </div>
                    <button className="text-button" type="button" onClick={() => setActive("Work Orders")}>View all →</button>
                  </div>
                  <div className="work-list">
                    {workOrders.map(order => (
                      <div className="work-item" key={order.id}>
                        <div className="work-title">
                          <div><strong>{order.product}</strong><span>{order.id}</span></div>
                          <span className={`status ${order.status === "Completed" ? "status-approved" : "status-in-transit"}`}>{order.status}</span>
                        </div>
                        <div className="progress-track"><div className="progress-value" style={{ width: `${order.progress}%` }} /></div>
                        <div className="progress-meta"><span>{order.progress}% complete</span><span>Due {order.due}</span></div>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="panel quality-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Quality Snapshot</h2>
                      <p>Inspection summary</p>
                    </div>
                    <button className="text-button" type="button" onClick={() => setActive("Quality")}>View all →</button>
                  </div>
                  <div className="quality-score">
                    <div className="score-ring"><div><strong>96.8%</strong><span>PASS RATE</span></div></div>
                    <div className="quality-stats">
                      <div><span className="legend-dot pass" />Passed <strong>121</strong></div>
                      <div><span className="legend-dot review" />Under Review <strong>4</strong></div>
                      <div><span className="legend-dot fail" />Rejected <strong>3</strong></div>
                    </div>
                  </div>
                  <div className="quality-footer">128 inspections recorded in this sample period</div>
                </article>
              </section>
            </>
          )}

          {active === "Procurement" && (
            <section className="panel full-panel">
              <div className="panel-heading">
                <div><h2>Purchase Orders</h2><p>Procurement register · demonstration records</p></div>
                <button className="button button-primary" type="button" onClick={() => setShowOrderForm(true)}>＋ Create Order</button>
              </div>
              <input className="search-input" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search order, supplier or status..." aria-label="Search purchase orders" />
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ORDER ID</th><th>SUPPLIER</th><th>ORDER DATE</th><th>AMOUNT</th><th>STATUS</th></tr></thead>
                  <tbody>{filteredOrders.map(order => <tr key={order.id}><td className="table-id">{order.id}</td><td>{order.supplier}</td><td>{order.date}</td><td className="amount">{order.amount}</td><td><span className="status status-in-transit">{order.status}</span></td></tr>)}</tbody>
                </table>
                {filteredOrders.length === 0 && <div className="empty-state">No purchase orders match your search.</div>}
              </div>
            </section>
          )}

          {active === "Inventory" && (
            <section className="panel full-panel">
              <div className="panel-heading"><div><h2>Inventory Register</h2><p>Sample raw material stock by warehouse</p></div></div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ITEM</th><th>SKU</th><th>AVAILABLE</th><th>REORDER LEVEL</th><th>WAREHOUSE</th><th>STATUS</th></tr></thead>
                  <tbody>{inventory.map(item => <tr key={item.sku}><td>{item.name}</td><td className="table-id">{item.sku}</td><td>{item.quantity} {item.unit}</td><td>{item.level} {item.unit}</td><td>{item.warehouse}</td><td><span className={`status ${item.quantity < item.level ? "status-awaiting-receipt" : "status-approved"}`}>{item.quantity < item.level ? "Reorder Required" : "Healthy"}</span></td></tr>)}</tbody>
                </table>
              </div>
            </section>
          )}

          {active !== "Overview" && active !== "Procurement" && active !== "Inventory" && (
            <section className="panel module-placeholder">
              <div className="placeholder-icon">▦</div>
              <h2>{active} workspace</h2>
              <p>This module is represented in the Assessment 01 interface. Its business workflows and persistent operations will be connected in subsequent backend assessments.</p>
              <button className="button button-secondary" type="button" onClick={() => setActive("Overview")}>Return to overview</button>
            </section>
          )}

          <footer className="footer">
            <span>© 2026 SupplySphere · Manufacturing Operations Platform</span>
            <span>Assessment 01 · Frontend Demonstration</span>
          </footer>
        </div>
      </section>

      {showOrderForm && (
        <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setShowOrderForm(false); }}>
          <form className="modal" onSubmit={createDemoOrder}>
            <div className="modal-heading"><div><h2>New Purchase Order</h2><p>Create a sample procurement entry</p></div><button type="button" className="modal-close" onClick={() => setShowOrderForm(false)} aria-label="Close">×</button></div>
            <label>Supplier<input required minLength={2} placeholder="Enter supplier name" /></label>
            <label>Material / Item<input required minLength={2} placeholder="Enter material description" /></label>
            <div className="form-row">
              <label>Quantity<input required type="number" min="1" placeholder="Quantity" /></label>
              <label>Estimated Amount (₹)<input required type="number" min="1" placeholder="Amount" /></label>
            </div>
            <div className="modal-note">Demo only: this entry will not be saved to a server or database.</div>
            <div className="modal-actions"><button type="button" className="button button-secondary" onClick={() => setShowOrderForm(false)}>Cancel</button><button type="submit" className="button button-primary">Create Demo Order</button></div>
          </form>
        </div>
      )}
    </main>
  );
}