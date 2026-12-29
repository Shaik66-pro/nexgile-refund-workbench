/* Pure Frontend Dark SaaS UI/UX Structure — Empty Placeholders Only (No Data, No API Calls, No Business Logic) */
(() => {
  const { createElement: h, useState } = React;

  function OutlineIcon({ name, size = 16 }) {
    const p = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" };
    switch (name) {
      case "grid": return h("svg", p, h("rect", { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }), h("rect", { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }), h("rect", { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }), h("rect", { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }));
      case "chart": return h("svg", p, h("path", { d: "M3 3v18h18" }), h("path", { d: "M7 14l4-4 4 3 5-6" }));
      case "layers": return h("svg", p, h("polygon", { points: "12 2 2 7 12 12 22 7 12 2" }), h("polyline", { points: "2 12 12 17 22 12" }), h("polyline", { points: "2 17 12 22 22 17" }));
      case "activity": return h("svg", p, h("polyline", { points: "22 12 18 12 15 21 9 3 6 12 2 12" }));
      case "spark": return h("svg", p, h("path", { d: "M12 3l1.8 4.8L18.5 9.5l-4.7 1.7L12 16l-1.8-4.8L5.5 9.5l4.7-1.7L12 3z" }));
      case "sliders": return h("svg", p, h("line", { x1: 4, y1: 21, x2: 4, y2: 14 }), h("line", { x1: 4, y1: 10, x2: 4, y2: 3 }), h("line", { x1: 12, y1: 21, x2: 12, y2: 12 }), h("line", { x1: 12, y1: 8, x2: 12, y2: 3 }), h("line", { x1: 20, y1: 21, x2: 20, y2: 16 }), h("line", { x1: 20, y1: 12, x2: 20, y2: 3 }), h("line", { x1: 1, y1: 14, x2: 7, y2: 14 }), h("line", { x1: 9, y1: 8, x2: 15, y2: 8 }), h("line", { x1: 17, y1: 16, x2: 23, y2: 16 }));
      case "shield": return h("svg", p, h("path", { d: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" }));
      case "search": return h("svg", p, h("circle", { cx: 11, cy: 11, r: 7 }), h("line", { x1: 21, y1: 21, x2: 16.65, y2: 16.65 }));
      case "bell": return h("svg", p, h("path", { d: "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" }), h("path", { d: "M13.73 21a2 2 0 0 1-3.46 0" }));
      case "user": return h("svg", p, h("path", { d: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" }), h("circle", { cx: 12, cy: 7, r: 4 }));
      default: return h("svg", p, h("rect", { x: 4, y: 4, width: 16, height: 16, rx: 3 }));
    }
  }

  function SummaryCardPlaceholder({ title, accent, icon }) {
    return h(
      "div",
      { className: "glass-card summary-card" },
      h("div", { className: "summary-head" },
        h("span", { className: "summary-title" }, title),
        h("span", { className: `summary-icon ${accent}` }, h(OutlineIcon, { name: icon, size: 15 }))
      ),
      h("div", { className: "slot-bar lg", "aria-label": "Empty value placeholder" }),
      h("div", { className: "summary-footer" },
        h("div", { className: "slot-bar sm" }),
        h("div", { className: "pill-slot" })
      )
    );
  }

  function SaasDashboardTemplate() {
    const [activeNav, setActiveNav] = useState("item-1");
    const [chartTab, setChartTab] = useState("slot-a");
    const [mobileOpen, setMobileOpen] = useState(false);

    const groupPrimary = [
      { id: "item-1", label: "Dashboard", icon: "grid" },
      { id: "item-2", label: "Analytics", icon: "chart" },
      { id: "item-3", label: "Workspace", icon: "layers" },
      { id: "item-4", label: "Activity", icon: "activity" },
    ];
    const groupSecondary = [
      { id: "item-5", label: "Insights", icon: "spark" },
      { id: "item-6", label: "Settings", icon: "sliders" },
      { id: "item-7", label: "Security", icon: "shield" },
    ];

    const summarySlots = [
      { id: "s1", title: "Summary Card 01", accent: "orange", icon: "grid" },
      { id: "s2", title: "Summary Card 02", accent: "pink", icon: "chart" },
      { id: "s3", title: "Summary Card 03", accent: "green", icon: "activity" },
      { id: "s4", title: "Summary Card 04", accent: "neutral", icon: "layers" },
    ];

    const recommendationSlots = [
      { id: "r1", accent: "orange", icon: "spark" },
      { id: "r2", accent: "pink", icon: "sliders" },
      { id: "r3", accent: "green", icon: "shield" },
    ];

    const activitySlots = [
      { id: "a1", dot: "orange", icon: "activity" },
      { id: "a2", dot: "pink", icon: "layers" },
      { id: "a3", dot: "green", icon: "spark" },
      { id: "a4", dot: "orange", icon: "grid" },
    ];

    return h(
      "div",
      { className: "saas-shell" },
      h("div", { className: "sidebar-spacer" }),
      mobileOpen && h("div", { className: "sidebar-backdrop", "aria-hidden": "true", onClick: () => setMobileOpen(false) }),
      h(
        "aside",
        { className: `saas-sidebar ${mobileOpen ? "open" : ""}`, "aria-label": "Sidebar navigation" },
        h(
          "div",
          null,
          h("div", { className: "logo-slot" },
            h("div", { className: "logo-mark" }, h(OutlineIcon, { name: "layers", size: 17 })),
            h("div", { className: "logo-bars", style: { flex: 1 } },
              h("div", { className: "slot-bar md", style: { width: "66%" } }),
              h("div", { className: "slot-bar sm", style: { width: "44%" } })
            )
          ),
          h("div", { className: "nav-group" },
            h("div", { className: "nav-group-label" }, "Workspace"),
            groupPrimary.map(item =>
              h("button", {
                key: item.id,
                className: `nav-item ${activeNav === item.id ? "active" : ""}`,
                onClick: () => { setActiveNav(item.id); setMobileOpen(false); },
              },
                h("span", { className: "nav-item-left" }, h(OutlineIcon, { name: item.icon, size: 15 }), h("span", null, item.label)),
                h("span", { className: "nav-dot" })
              )
            )
          ),
          h("div", { className: "nav-group" },
            h("div", { className: "nav-group-label" }, "System"),
            groupSecondary.map(item =>
              h("button", {
                key: item.id,
                className: `nav-item ${activeNav === item.id ? "active" : ""}`,
                onClick: () => { setActiveNav(item.id); setMobileOpen(false); },
              },
                h("span", { className: "nav-item-left" }, h(OutlineIcon, { name: item.icon, size: 15 }), h("span", null, item.label)),
                h("span", { className: "nav-dot" })
              )
            )
          )
        ),

        h("div", { className: "promo-card", "aria-label": "Promotional card placeholder" },
          h("span", { className: "promo-badge" }, "Pro Plan"),
          h("div", { className: "slot-bar md", style: { width: "78%" } }),
          h("div", { className: "slot-bar sm", style: { width: "58%" } }),
          h("button", { className: "promo-cta", type: "button" }, "Action Placeholder")
        )
      ),

      h(
        "div",
        { className: "saas-main" },
        h("header", { className: "saas-topbar" },
          h("div", { className: "topbar-left" },
            h("button", { className: "mobile-toggle", "aria-label": "Toggle menu", onClick: () => setMobileOpen(v => !v) }, h(OutlineIcon, { name: "grid", size: 16 })),
            h("div", { className: "search-box" },
              h(OutlineIcon, { name: "search", size: 15 }),
              h("input", { className: "search-input", type: "text", placeholder: "Search placeholder…", "aria-label": "Search placeholder" }),
              h("span", { className: "kbd-slot" }, "⌘K")
            )
          ),
          h("div", { className: "topbar-actions" },
            h("button", { className: "icon-btn", type: "button", "aria-label": "Notifications placeholder" }, h(OutlineIcon, { name: "bell", size: 16 })),
            h("button", { className: "icon-btn", type: "button", "aria-label": "Preferences placeholder" }, h(OutlineIcon, { name: "sliders", size: 16 })),
            h("div", { className: "avatar-slot", "aria-label": "User avatar placeholder" }, h(OutlineIcon, { name: "user", size: 16 }))
          )
        ),

        h("main", { className: "saas-content" },
          h("section", { className: "summary-four-grid", "aria-label": "Four compact summary cards" },
            summarySlots.map(s => h(SummaryCardPlaceholder, { key: s.id, title: s.title, accent: s.accent, icon: s.icon }))
          ),

          h("section", { className: "main-split-grid", "aria-label": "Chart and recommendations" },
            h("div", { className: "glass-card" },
              h("div", { className: "section-head" },
                h("div", null,
                  h("h2", { className: "section-title" }, "Primary Chart Container"),
                  h("div", { className: "section-sub" }, "Empty chart layout — no plotted dataset")
                ),
                h("div", { className: "inline-row" },
                  h("span", { className: "accent-dot orange" }),
                  h("span", { className: "accent-dot pink" }),
                  h("span", { className: "accent-dot green" }),
                  h("div", { className: "segmented-pills" },
                    ["slot-a", "slot-b", "slot-c"].map((t, idx) =>
                      h("button", { key: t, className: `seg-pill ${chartTab === t ? "active" : ""}`, onClick: () => setChartTab(t) }, `View ${idx + 1}`)
                    )
                  )
                )
              ),
              h("div", { className: "empty-chart-canvas" },
                [0, 1, 2, 3, 4].map(i => h("div", { key: i, className: "chart-grid-row" }, h("span", { className: "chart-y-tick" }))),
                h("div", { className: "chart-x-ticks" },
                  [0, 1, 2, 3, 4, 5, 6].map(i => h("span", { key: i, className: "chart-x-tick" }))
                ),
                h("div", { className: "empty-chart-overlay" },
                  h(OutlineIcon, { name: "chart", size: 22 }),
                  h("span", null, "Empty Chart Layout Area")
                )
              )
            ),

            h("div", { className: "glass-card" },
              h("div", { className: "section-head" },
                h("div", null,
                  h("h2", { className: "section-title" }, "Recommendations"),
                  h("div", { className: "section-sub" }, "Empty placeholder slots")
                ),
                h("span", { className: "pill-slot" })
              ),
              h("div", { className: "rec-stack" },
                recommendationSlots.map(rec =>
                  h("div", { key: rec.id, className: "rec-item" },
                    h("div", { className: "rec-left" },
                      h("span", { className: `summary-icon ${rec.accent}` }, h(OutlineIcon, { name: rec.icon, size: 15 })),
                      h("div", { className: "rec-bars" },
                        h("div", { className: "slot-bar md", style: { width: "76%" } }),
                        h("div", { className: "slot-bar sm", style: { width: "50%" } })
                      )
                    ),
                    h("button", { className: "subtle-btn", type: "button" }, "Slot")
                  )
                )
              )
            )
          ),

          h("section", { className: "main-split-grid", "aria-label": "Recent activity container" },
            h("div", { className: "glass-card" },
              h("div", { className: "section-head" },
                h("div", null,
                  h("h2", { className: "section-title" }, "Recent Activity"),
                  h("div", { className: "section-sub" }, "Empty activity container — no sample records")
                ),
                h("button", { className: "subtle-btn", type: "button" }, "Filter")
              ),
              h("div", { className: "activity-stack" },
                activitySlots.map(row =>
                  h("div", { key: row.id, className: "activity-slot-row" },
                    h("div", { className: "activity-slot-left" },
                      h("div", { className: "circle-icon-slot" }, h(OutlineIcon, { name: row.icon, size: 15 })),
                      h("div", { className: "rec-bars" },
                        h("div", { className: "slot-bar md", style: { width: "44%" } }),
                        h("div", { className: "slot-bar sm", style: { width: "26%" } })
                      )
                    ),
                    h("div", { className: "inline-row" },
                      h("span", { className: `accent-dot ${row.dot}` }),
                      h("div", { className: "pill-slot" })
                    )
                  )
                )
              )
            )
          )
        )
      )
    );
  }

  ReactDOM.createRoot(document.getElementById("root")).render(h(SaasDashboardTemplate));
})();
