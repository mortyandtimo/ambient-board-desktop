/* Ambient Board SDK v1 — Schema-Driven Settings Form Renderer
 * Generates live edit controls directly from a widget package's settings.schema.json.
 */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function defaultsFromSchema(schema) {
    const out = {};
    const fields = schema && Array.isArray(schema.fields) ? schema.fields : [];
    for (const f of fields) {
      if (f && f.key && f.default !== undefined) out[f.key] = f.default;
    }
    return out;
  }

  function renderSchemaForm(container, schema, values, onChange) {
    const fields = schema && Array.isArray(schema.fields) ? schema.fields : [];
    if (!fields.length) {
      container.innerHTML = '<p class="sw-inh">此组件包未声明额外配置项</p>';
      return;
    }
    const vals = { ...defaultsFromSchema(schema), ...(values || {}) };
    container.innerHTML = fields
      .map((f) => {
        const k = esc(f.key);
        const lb = esc(f.label || f.key);
        const v = vals[f.key];
        if (f.type === "boolean") {
          return (
            '<label class="row"><span>' + lb + '</span>' +
            '<input type="checkbox" class="sw-toggle" data-sf-key="' + k + '"' + (v ? " checked" : "") + "></label>"
          );
        }
        if (f.type === "number") {
          return (
            '<label class="row"><span>' + lb + '</span>' +
            '<input type="number" data-sf-key="' + k + '" min="' + (f.min ?? 0) + '" max="' + (f.max ?? 999) + '" value="' + esc(v ?? f.default ?? 0) + '" style="width:92px"></label>'
          );
        }
        if (f.type === "color") {
          return (
            '<label class="row"><span>' + lb + '</span>' +
            '<input type="color" class="sw-color" data-sf-key="' + k + '" value="' + esc(v || f.default || "#2563eb") + '"></label>'
          );
        }
        if (f.type === "select" && Array.isArray(f.options)) {
          const opts = f.options
            .map(([ov, ol]) => '<option value="' + esc(ov) + '"' + (String(v) === String(ov) ? " selected" : "") + ">" + esc(ol || ov) + "</option>")
            .join("");
          return '<label class="row"><span>' + lb + '</span><select data-sf-key="' + k + '">' + opts + "</select></label>";
        }
        return (
          '<label><span>' + lb + '</span>' +
          '<input type="text" data-sf-key="' + k + '" value="' + esc(v == null ? "" : v) + '" placeholder="' + esc(f.placeholder || "") + '"></label>'
        );
      })
      .join("");

    container.querySelectorAll("[data-sf-key]").forEach((el) => {
      const key = el.dataset.sfKey;
      const f = fields.find((x) => x.key === key);
      const fire = () => {
        let nextVal;
        if (el.type === "checkbox") nextVal = el.checked;
        else if (el.type === "number") nextVal = Number(el.value);
        else nextVal = el.value;
        if (f && f.type === "number") {
          if (typeof f.min === "number") nextVal = Math.max(f.min, nextVal);
          if (typeof f.max === "number") nextVal = Math.min(f.max, nextVal);
        }
        onChange(key, nextVal);
      };
      el.oninput = fire;
      el.onchange = fire;
    });
  }

  window.SchemaForm = { defaultsFromSchema, renderSchemaForm };
})();
