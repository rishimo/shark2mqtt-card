/* Shark2MQTT custom Lovelace card
 * https://github.com/CamSoper/shark2mqtt
 * Config:
 *   type: custom:shark2mqtt-card
 *   entity: vacuum.rimo
 *   name: Rimo              (optional)
 *   show_map: true          (optional)
 */

const CARD_VERSION = "1.0.0";

const STATE_LABELS = {
  cleaning: "Cleaning",
  docked: "Docked",
  returning: "Returning",
  paused: "Paused",
  idle: "Idle",
  error: "Error",
};

const STATE_ICONS = {
  cleaning: "mdi:robot-vacuum",
  docked: "mdi:home-battery",
  returning: "mdi:home-import-outline",
  paused: "mdi:pause-circle-outline",
  idle: "mdi:robot-vacuum-off",
  error: "mdi:alert-circle",
};

const FAN_LABELS = { eco: "Eco", normal: "Normal", max: "Max" };
const FAN_ICONS = { eco: "mdi:leaf", normal: "mdi:fan", max: "mdi:fan-chevron-up" };

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));

class Shark2MqttCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._selected = new Set();
    this._sig = "";
    this._busy = false;
    this._error = null;
    this._localMode = null;
    this.shadowRoot.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-act]");
      if (!btn || btn.disabled) return;
      ev.stopPropagation();
      this._onAction(btn.dataset.act, btn.dataset);
    });
  }

  static getConfigElement() {
    return document.createElement("hui-entities-card-editor");
  }

  static getStubConfig(hass) {
    const vac = Object.keys(hass?.states || {}).find((id) => id.startsWith("vacuum."));
    return { entity: vac || "vacuum.rimo" };
  }

  setConfig(config) {
    if (!config || !config.entity) throw new Error("You need to define an entity");
    if (!config.entity.startsWith("vacuum.")) throw new Error("entity must be a vacuum.* entity");
    this._config = { show_map: true, ...config };
    this._base = config.entity.split(".")[1];
    this._sig = "";
    if (this._hass) this._render();
  }

  getCardSize() {
    return 12;
  }

  set hass(hass) {
    this._hass = hass;
    const sig = this._signature();
    if (sig !== this._sig) {
      this._sig = sig;
      this._render();
    }
  }

  _ent(id) {
    return this._hass?.states?.[id];
  }

  _st(id, fallback = "—") {
    return this._ent(id)?.state ?? fallback;
  }

  _id(domain, suffix) {
    return `${domain}.${this._base}_${suffix}`;
  }

  _signature() {
    const ids = [
      this._config.entity,
      this._id("select", "clean_mode"),
      this._id("binary_sensor", "emptying_bin"),
      this._id("binary_sensor", "charging"),
      this._id("binary_sensor", "error"),
      this._id("binary_sensor", "warning"),
      this._id("binary_sensor", "mission_complete"),
      this._id("sensor", "battery"),
      this._id("sensor", "error_status"),
      this._id("sensor", "dock_error_code"),
      this._id("sensor", "wifi_signal"),
      this._id("sensor", "total_runtime"),
      this._id("image", "floor_plan"),
    ];
    const parts = ids.map((id) => {
      const s = this._ent(id);
      return s ? `${s.state}|${s.last_updated || ""}` : "-";
    });
    parts.push([...this._selected].join(","));
    parts.push(String(this._busy));
    parts.push(String(this._error || ""));
    parts.push(String(this._localMode || ""));
    return parts.join(";");
  }

  _modeInfo() {
    const sel = this._ent(this._id("select", "clean_mode"));
    const options = sel?.attributes?.options || ["Normal", "Matrix"];
    let mode = sel?.state && options.includes(sel.state) ? sel.state : this._localMode || options[0];
    if (!options.includes(mode)) mode = options[0];
    return { entityId: sel ? this._id("select", "clean_mode") : null, options, mode };
  }

  _cleanParams(rooms) {
    const { mode } = this._modeInfo();
    const matrix = mode === "Matrix";
    return {
      rooms,
      clean_type: mode === "Wet" ? "wet" : "dry",
      clean_count: matrix ? 2 : 1,
      mode: matrix ? "UltraClean" : "UserRoom",
    };
  }

  async _call(domain, service, data) {
    if (this._busy) return;
    this._busy = true;
    this._error = null;
    this._sig = "";
    this._render();
    try {
      await this._hass.callService(domain, service, data);
    } catch (err) {
      this._error = err?.message || String(err);
    } finally {
      this._busy = false;
      this._sig = "";
      this._render();
    }
  }

  _onAction(act, data) {
    const entityId = this._config.entity;
    const rooms = this._vacRooms();
    switch (act) {
      case "toggle-room": {
        const room = decodeURIComponent(data.room || "");
        if (!room) return;
        if (this._selected.has(room)) this._selected.delete(room);
        else this._selected.add(room);
        this._sig = "";
        this._render();
        return;
      }
      case "select-all":
        rooms.forEach((r) => this._selected.add(r));
        this._sig = "";
        this._render();
        return;
      case "clear":
        this._selected.clear();
        this._sig = "";
        this._render();
        return;
      case "clean-selected": {
        const picked = rooms.filter((r) => this._selected.has(r));
        if (!picked.length) return;
        this._call("vacuum", "send_command", {
          entity_id: entityId,
          command: "clean_rooms",
          params: this._cleanParams(picked),
        });
        return;
      }
      case "clean-all":
        this._call("vacuum", "start", { entity_id: entityId });
        return;
      case "pause":
        this._call("vacuum", "pause", { entity_id: entityId });
        return;
      case "resume":
      case "start":
        this._call("vacuum", "start", { entity_id: entityId });
        return;
      case "stop":
        this._call("vacuum", "stop", { entity_id: entityId });
        return;
      case "dock":
        this._call("vacuum", "return_to_base", { entity_id: entityId });
        return;
      case "locate":
        this._call("vacuum", "locate", { entity_id: entityId });
        return;
      case "fan":
        if (data.fan) this._call("vacuum", "set_fan_speed", { entity_id: entityId, fan_speed: data.fan });
        return;
      case "mode": {
        const option = decodeURIComponent(data.option || "");
        const info = this._modeInfo();
        if (!option) return;
        this._localMode = option;
        if (info.entityId) {
          this._call("select", "select_option", { entity_id: info.entityId, option });
        } else {
          this._sig = "";
          this._render();
        }
        return;
      }
      default:
        return;
    }
  }

  _vacRooms() {
    const attrs = this._ent(this._config.entity)?.attributes || {};
    const list = Array.isArray(attrs.rooms) ? attrs.rooms : [];
    const existing = new Set(list);
    [...this._selected].forEach((r) => {
      if (!existing.has(r)) this._selected.delete(r);
    });
    return list;
  }

  _render() {
    if (!this._config || !this._hass || !this.shadowRoot) return;
    const vac = this._ent(this._config.entity);
    if (!vac) {
      this.shadowRoot.innerHTML = this._styles() + `<ha-card><div class="card empty">Entity ${esc(this._config.entity)} not found.</div></ha-card>`;
      return;
    }

    const a = vac.attributes || {};
    const state = vac.state || "unknown";
    const name = this._config.name || a.friendly_name || this._config.entity;
    const rooms = this._vacRooms();
    const modeInfo = this._modeInfo();
    const fan = a.fan_speed || "eco";
    const fanList = Array.isArray(a.fan_speed_list) && a.fan_speed_list.length
      ? a.fan_speed_list
      : ["eco", "normal", "max"];
    const battery = a.battery_level ?? this._st(this._id("sensor", "battery"), "—");
    const charging = a.is_charging ?? (this._st(this._id("binary_sensor", "charging"), "off") === "on");
    const emptying = this._st(this._id("binary_sensor", "emptying_bin"), "off") === "on";
    const errorText = this._st(this._id("sensor", "error_status"), a.error_text || "No error");
    const dockError = this._st(this._id("sensor", "dock_error_code"), a.dock_error_code ?? "—");
    const wifi = this._st(this._id("sensor", "wifi_signal"), a.rssi ?? "—");
    const runtime = this._st(this._id("sensor", "total_runtime"), a.run_time_cumulative ?? "—");
    const warning = this._st(this._id("binary_sensor", "warning"), "off") === "on";
    const hasError = state === "error" || (errorText && errorText !== "No error") || warning;
    const mission = this._st(this._id("binary_sensor", "mission_complete"), null);
    const imageEnt = this._ent(this._id("image", "floor_plan"));
    const mapUrl = imageEnt?.attributes?.entity_picture;

    const selected = rooms.filter((r) => this._selected.has(r));
    const selectedCount = selected.length;
    const active = state === "cleaning" || state === "returning";
    const paused = state === "paused";

    const statusLabel = STATE_LABELS[state] || state;
    const statusIcon = STATE_ICONS[state] || "mdi:robot-vacuum";
    const statusClass = ["cleaning", "returning", "paused", "error"].includes(state) ? state : "docked";

    const cleanLabel = selectedCount === 0
      ? "Select rooms"
      : selectedCount === 1
        ? `Clean ${selected[0]}`
        : `Clean ${selectedCount} rooms`;

    const binIssue = errorText && errorText !== "No error" && /dustbin|\bbin\b/i.test(errorText);
    const binLabel = binIssue ? errorText : emptying ? "Emptying…" : "Idle";
    const binClass = emptying || binIssue ? "warn" : "";

    const actionButtons = [];
    if (active) {
      actionButtons.push(`<button class="icon-btn" data-act="pause" ${this._busy ? "disabled" : ""}><ha-icon icon="mdi:pause"></ha-icon><span>Pause</span></button>`);
    }
    if (paused) {
      actionButtons.push(`<button class="icon-btn primary-soft" data-act="resume" ${this._busy ? "disabled" : ""}><ha-icon icon="mdi:play"></ha-icon><span>Resume</span></button>`);
    }
    if (!active && !paused && state !== "docked") {
      actionButtons.push(`<button class="icon-btn primary-soft" data-act="start" ${this._busy ? "disabled" : ""}><ha-icon icon="mdi:play"></ha-icon><span>Start</span></button>`);
    }
    if (state !== "docked") {
      actionButtons.push(`<button class="icon-btn" data-act="dock" ${this._busy ? "disabled" : ""}><ha-icon icon="mdi:home-import-outline"></ha-icon><span>Dock</span></button>`);
    }
    if (active || paused) {
      actionButtons.push(`<button class="icon-btn" data-act="stop" ${this._busy ? "disabled" : ""}><ha-icon icon="mdi:stop"></ha-icon><span>Stop</span></button>`);
    }
    actionButtons.push(`<button class="icon-btn" data-act="locate" ${this._busy ? "disabled" : ""}><ha-icon icon="mdi:map-marker-radius"></ha-icon><span>Locate</span></button>`);

    const roomChips = rooms.map((room) => {
      const on = this._selected.has(room);
      return `<button class="chip ${on ? "on" : ""}" data-act="toggle-room" data-room="${encodeURIComponent(room)}" aria-pressed="${on}">
        <ha-icon icon="${on ? "mdi:check-circle" : "mdi:floor-plan"}"></ha-icon><span>${esc(room)}</span>
      </button>`;
    }).join("");

    const fanButtons = fanList.map((speed) => `
      <button class="seg-btn ${fan === speed ? "on" : ""}" data-act="fan" data-fan="${esc(speed)}" ${this._busy ? "disabled" : ""}>
        <ha-icon icon="${FAN_ICONS[speed] || "mdi:fan"}"></ha-icon><span>${esc(FAN_LABELS[speed] || speed)}</span>
      </button>`).join("");

    const modeButtons = modeInfo.options.map((opt) => `
      <button class="seg-btn ${modeInfo.mode === opt ? "on" : ""}" data-act="mode" data-option="${encodeURIComponent(opt)}" ${this._busy ? "disabled" : ""}>
        <ha-icon icon="${opt === "Matrix" ? "mdi:grid" : opt === "Wet" ? "mdi:water" : "mdi:broom"}"></ha-icon><span>${esc(opt)}</span>
      </button>`).join("");

    const errorBanner = this._error
      ? `<div class="banner error"><ha-icon icon="mdi:alert-circle"></ha-icon><span>${esc(this._error)}</span></div>`
      : hasError
        ? `<div class="banner error"><ha-icon icon="mdi:alert-circle"></ha-icon><span>${esc(warning && errorText === "No error" ? "Robot warning" : errorText)}</span></div>`
        : "";

    const mapHtml = this._config.show_map && mapUrl
      ? `<div class="map-wrap"><img class="map" src="${esc(this._hass.hassUrl ? this._hass.hassUrl(mapUrl) : mapUrl)}" alt="${esc(name)} floor plan" loading="lazy"></div>`
      : "";

    this.shadowRoot.innerHTML = `${this._styles()}
      <ha-card>
        <div class="card">
          <div class="header">
            <div class="title-wrap">
              <div class="vac-icon ${statusClass}"><ha-icon icon="${statusIcon}"></ha-icon></div>
              <div class="title-text">
                <div class="name">${esc(name)}</div>
                <div class="sub">${esc(a.model_number || "Shark robot vacuum")} · <span class="status-text ${statusClass}">${esc(statusLabel)}</span></div>
              </div>
            </div>
            <div class="battery-pill ${charging ? "charging" : ""}">
              <ha-icon icon="${charging ? "mdi:battery-charging" : "mdi:battery"}"></ha-icon>
              <span>${esc(battery)}${battery === "—" ? "" : "%"}</span>
            </div>
          </div>

          ${errorBanner}

          <div class="stats">
            <div class="stat"><ha-icon icon="mdi:delete-outline"></ha-icon><div><div class="stat-label">Bin</div><div class="stat-value ${binClass}">${esc(binLabel)}</div></div></div>
            <div class="stat"><ha-icon icon="mdi:home-alert-outline"></ha-icon><div><div class="stat-label">Dock error</div><div class="stat-value">${esc(dockError)}</div></div></div>
            <div class="stat"><ha-icon icon="mdi:wifi"></ha-icon><div><div class="stat-label">Wi-Fi</div><div class="stat-value">${esc(wifi)}${wifi === "—" ? "" : " dBm"}</div></div></div>
            <div class="stat"><ha-icon icon="mdi:history"></ha-icon><div><div class="stat-label">Runtime</div><div class="stat-value">${esc(runtime)} h</div></div></div>
          </div>

          ${mapHtml}

          <div class="actions">${actionButtons.join("")}</div>

          <div class="section-head">
            <span class="section-title">Rooms</span>
            <div class="links">
              <button class="link" data-act="select-all" ${rooms.length ? "" : "disabled"}>Select all</button>
              <button class="link" data-act="clear" ${selectedCount ? "" : "disabled"}>Clear</button>
            </div>
          </div>
          ${rooms.length
            ? `<div class="chips">${roomChips}</div>
               <div class="room-actions">
                 <button class="btn primary" data-act="clean-selected" ${selectedCount && !this._busy ? "" : "disabled"}>
                   <ha-icon icon="${selectedCount > 1 ? "mdi:playlist-play" : "mdi:play"}"></ha-icon><span>${esc(cleanLabel)}</span>
                 </button>
                 <button class="btn secondary" data-act="clean-all" ${this._busy ? "disabled" : ""}>
                   <ha-icon icon="mdi:home-floor-1"></ha-icon><span>Clean ALL</span>
                 </button>
               </div>`
            : `<div class="muted">No room data reported by the robot yet.</div>`}

          <div class="section-head">
            <span class="section-title">Suction power</span>
            <span class="hint">remembered while docked</span>
          </div>
          <div class="seg">${fanButtons}</div>

          <div class="section-head">
            <span class="section-title">Clean mode</span>
            <span class="hint">${modeInfo.mode === "Matrix" ? "two-pass UltraClean" : modeInfo.mode === "Wet" ? "mop pass" : "single pass"}</span>
          </div>
          <div class="seg">${modeButtons}</div>

          ${mission !== null
            ? `<div class="footer-note"><ha-icon icon="${mission === "on" ? "mdi:flag-checkered" : "mdi:flag-outline"}"></ha-icon> Mission complete: ${mission === "on" ? "yes" : "no"}</div>`
            : ""}
        </div>
      </ha-card>`;
  }

  _styles() {
    return `<style>
      :host { display: block; }
      ha-card { overflow: hidden; }
      .card { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
      .card.empty { color: var(--secondary-text-color); }
      .header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .title-wrap { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .vac-icon { width: 44px; height: 44px; border-radius: 14px; display: grid; place-items: center; flex: none;
        background: color-mix(in srgb, var(--primary-color) 14%, transparent); color: var(--primary-color); }
      .vac-icon.cleaning, .vac-icon.returning { background: color-mix(in srgb, var(--primary-color) 24%, transparent); }
      .vac-icon.paused { background: color-mix(in srgb, var(--warning-color, #ff9800) 20%, transparent); color: var(--warning-color, #ff9800); }
      .vac-icon.error { background: color-mix(in srgb, var(--error-color, #db4437) 20%, transparent); color: var(--error-color, #db4437); }
      .vac-icon ha-icon { --mdc-icon-size: 26px; }
      .title-text { min-width: 0; }
      .name { font-size: 1.15rem; font-weight: 600; color: var(--primary-text-color); line-height: 1.2; }
      .sub { font-size: 0.8rem; color: var(--secondary-text-color); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .status-text.cleaning { color: var(--primary-color); font-weight: 600; }
      .status-text.error { color: var(--error-color, #db4437); font-weight: 600; }
      .status-text.paused { color: var(--warning-color, #ff9800); font-weight: 600; }
      .battery-pill { display: flex; align-items: center; gap: 4px; padding: 6px 10px; border-radius: 999px; flex: none;
        background: color-mix(in srgb, var(--primary-text-color) 7%, transparent); color: var(--primary-text-color); font-size: 0.85rem; font-weight: 600; }
      .battery-pill.charging { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 12%, transparent); }
      .battery-pill ha-icon { --mdc-icon-size: 18px; }
      .banner { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 12px; font-size: 0.85rem; line-height: 1.3; }
      .banner.error { background: color-mix(in srgb, var(--error-color, #db4437) 12%, transparent); color: var(--error-color, #db4437); }
      .banner ha-icon { --mdc-icon-size: 18px; flex: none; }
      .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
      .stat { display: flex; align-items: center; gap: 8px; padding: 10px; border-radius: 12px; min-width: 0;
        background: color-mix(in srgb, var(--primary-text-color) 4%, transparent); }
      .stat ha-icon { --mdc-icon-size: 18px; color: var(--secondary-text-color); flex: none; }
      .stat > div { min-width: 0; }
      .stat-label { font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .stat-value { font-size: 0.85rem; font-weight: 600; color: var(--primary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .stat-value.warn { color: var(--warning-color, #ff9800); }
      .map-wrap { border-radius: 14px; overflow: hidden; background: color-mix(in srgb, var(--primary-text-color) 4%, transparent); display: flex; justify-content: center; }
      .map { width: 100%; max-height: 260px; object-fit: contain; display: block; }
      .actions { display: flex; flex-wrap: wrap; gap: 8px; }
      .icon-btn { display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 999px; border: none; cursor: pointer;
        font: inherit; font-size: 0.85rem; font-weight: 600; color: var(--primary-text-color);
        background: color-mix(in srgb, var(--primary-text-color) 7%, transparent); transition: background 0.15s ease; }
      .icon-btn:hover { background: color-mix(in srgb, var(--primary-text-color) 13%, transparent); }
      .icon-btn.primary-soft { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 14%, transparent); }
      .icon-btn ha-icon { --mdc-icon-size: 18px; }
      .icon-btn:disabled, .btn:disabled, .seg-btn:disabled, .chip:disabled, .link:disabled { opacity: 0.45; cursor: default; }
      .section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-top: 2px; }
      .section-title { font-size: 0.9rem; font-weight: 600; color: var(--primary-text-color); }
      .hint { font-size: 0.72rem; color: var(--secondary-text-color); }
      .links { display: flex; gap: 10px; }
      .link { background: none; border: none; padding: 0; cursor: pointer; font: inherit; font-size: 0.78rem; font-weight: 600; color: var(--primary-color); }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chip { display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 999px; cursor: pointer;
        font: inherit; font-size: 0.82rem; font-weight: 500; color: var(--primary-text-color); border: 1px solid var(--divider-color, rgba(0,0,0,0.12));
        background: transparent; transition: all 0.15s ease; }
      .chip:hover { border-color: var(--primary-color); }
      .chip.on { background: color-mix(in srgb, var(--primary-color) 16%, transparent); border-color: var(--primary-color); color: var(--primary-color); font-weight: 600; }
      .chip ha-icon { --mdc-icon-size: 16px; }
      .room-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; padding: 11px 14px; border-radius: 12px; border: none;
        cursor: pointer; font: inherit; font-size: 0.88rem; font-weight: 600; transition: filter 0.15s ease, background 0.15s ease; }
      .btn.primary { background: var(--primary-color); color: var(--primary-text-color, #fff); color: var(--text-primary-color, #fff); }
      .btn.primary:hover:not(:disabled) { filter: brightness(1.08); }
      .btn.secondary { background: color-mix(in srgb, var(--primary-color) 12%, transparent); color: var(--primary-color); }
      .btn.secondary:hover:not(:disabled) { background: color-mix(in srgb, var(--primary-color) 18%, transparent); }
      .btn ha-icon { --mdc-icon-size: 18px; }
      .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; padding: 4px; border-radius: 14px;
        background: color-mix(in srgb, var(--primary-text-color) 5%, transparent); }
      .seg-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 9px 8px; border-radius: 10px; border: none;
        cursor: pointer; font: inherit; font-size: 0.82rem; font-weight: 600; color: var(--secondary-text-color); background: transparent; transition: all 0.15s ease; }
      .seg-btn:hover:not(:disabled) { color: var(--primary-text-color); }
      .seg-btn.on { background: var(--card-background-color, #fff); color: var(--primary-color); box-shadow: 0 1px 4px rgba(0,0,0,0.14); }
      .seg-btn ha-icon { --mdc-icon-size: 17px; }
      .muted { font-size: 0.82rem; color: var(--secondary-text-color); }
      .footer-note { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; color: var(--secondary-text-color); }
      .footer-note ha-icon { --mdc-icon-size: 15px; }
      @media (max-width: 420px) {
        .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .room-actions { grid-template-columns: 1fr; }
      }
    </style>`;
  }
}

if (!customElements.get("shark2mqtt-card")) {
  customElements.define("shark2mqtt-card", Shark2MqttCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "shark2mqtt-card")) {
  window.customCards.push({
    type: "shark2mqtt-card",
    name: "Shark2MQTT Vacuum Card",
    description: "Room, multi-room and whole-floor cleaning with remembered suction power for shark2mqtt robots.",
    preview: true,
    documentationURL: "https://github.com/CamSoper/shark2mqtt",
  });
}

console.info(`%c SHARK2MQTT-CARD %c v${CARD_VERSION} `, "background:#3b82f6;color:#fff;font-weight:700;border-radius:4px 0 0 4px", "background:#1e293b;color:#fff;border-radius:0 4px 4px 0");
