/* Ambient Board v8 — Host-Agnostic Declarative Surface Renderer & Safe Action Engine
 * Knows ZERO business domains; evaluates generic declarative UI trees and safe state transitions.
 * Evaluates pure JSON specs: computed derivations, conditional blocks, loops, generic UI primitives,
 * and safe declarative state transitions (zero eval / zero new Function).
 */
(function (root) {
  "use strict";

  var uidCounter = 1;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clone(o) {
    return o == null ? o : JSON.parse(JSON.stringify(o));
  }

  function getPath(obj, pathStr) {
    if (!obj || !pathStr) return undefined;
    var parts = String(pathStr).split(".");
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function setPath(obj, pathStr, val) {
    if (!obj || !pathStr) return;
    var parts = String(pathStr).split(".");
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null || typeof cur[parts[i]] !== "object") cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }

  function resolveValue(val, ctx) {
    if (val == null) return val;
    if (typeof val === "string") {
      if (val.indexOf("{{") === -1) return val;
      var exact = val.match(/^\{\{\s*([^{}]+?)\s*\}\}$/);
      if (exact) {
        var direct = resolveToken(exact[1], ctx);
        return direct === undefined ? "" : direct;
      }
      return val.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (_, expr) {
        var r = resolveToken(expr, ctx);
        return r == null ? "" : String(r);
      });
    }
    if (typeof val === "object" && !Array.isArray(val)) {
      if (typeof val.ref === "string") return resolveToken(val.ref, ctx);
      if (val.ternary) {
        return evalCond(val.ternary.cond, ctx)
          ? resolveValue(val.ternary.then, ctx)
          : resolveValue(val.ternary.else, ctx);
      }
      if (val.formatMoney !== undefined) {
        var num = Number(resolveValue(val.formatMoney, ctx)) || 0;
        return (val.prefix || "¥") + Math.round(num).toLocaleString();
      }
    }
    return val;
  }

  function resolveToken(expr, ctx) {
    var key = String(expr).trim();
    if (key.indexOf("state.") === 0) return getPath(ctx.state, key.slice(6));
    if (key.indexOf("computed.") === 0) return getPath(ctx.computed, key.slice(9));
    if (key.indexOf("item.") === 0) return getPath(ctx.item, key.slice(5));
    if (key.indexOf("surface.") === 0) return getPath(ctx.surface, key.slice(8));
    if (key === "index") return ctx.index;
    if (key === "item") return ctx.item;
    var fromComp = getPath(ctx.computed, key);
    if (fromComp !== undefined) return fromComp;
    return getPath(ctx.state, key);
  }

  function evalCond(cond, ctx) {
    if (cond == null) return true;
    if (typeof cond === "boolean") return cond;
    if (typeof cond === "string") return !!resolveToken(cond, ctx);
    if (typeof cond !== "object") return !!cond;
    if (typeof cond.ref === "string") return !!resolveToken(cond.ref, ctx);
    if (cond.not !== undefined) return !evalCond(cond.not, ctx);
    if (Array.isArray(cond.and)) return cond.and.every(function (c) { return evalCond(c, ctx); });
    if (Array.isArray(cond.or)) return cond.or.some(function (c) { return evalCond(c, ctx); });
    if (Array.isArray(cond.eq)) return resolveValue(cond.eq[0], ctx) === resolveValue(cond.eq[1], ctx);
    if (Array.isArray(cond.neq)) return resolveValue(cond.neq[0], ctx) !== resolveValue(cond.neq[1], ctx);
    if (Array.isArray(cond.lte)) return Number(resolveValue(cond.lte[0], ctx)) <= Number(resolveValue(cond.lte[1], ctx));
    if (Array.isArray(cond.lt)) return Number(resolveValue(cond.lt[0], ctx)) < Number(resolveValue(cond.lt[1], ctx));
    if (Array.isArray(cond.gte)) return Number(resolveValue(cond.gte[0], ctx)) >= Number(resolveValue(cond.gte[1], ctx));
    if (Array.isArray(cond.gt)) return Number(resolveValue(cond.gt[0], ctx)) > Number(resolveValue(cond.gt[1], ctx));
    return true;
  }

  /* Safe Declarative Derived Computations */
  function computeDerivations(state, computedSpec, surfaceMeta) {
    var computed = {};
    if (!computedSpec || typeof computedSpec !== "object") return computed;
    var ctx = { state: state || {}, computed: computed, surface: surfaceMeta || {} };

    var keys = Object.keys(computedSpec);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      var def = computedSpec[k];
      if (!def || typeof def !== "object") { computed[k] = def; continue; }
      var op = def.op;
      var arr = def.from ? resolveToken(def.from, ctx) : null;
      if (op === "min" && Array.isArray(arr)) {
        if (!arr.length) { computed[k] = def.default != null ? def.default : 0; }
        else {
          var mn = Infinity;
          for (var mi = 0; mi < arr.length; mi++) {
            var mv = Number(def.field ? arr[mi][def.field] : arr[mi]);
            if (isFinite(mv) && mv < mn) mn = mv;
          }
          computed[k] = isFinite(mn) ? mn : (def.default != null ? def.default : 0);
        }
      } else if (op === "max" && Array.isArray(arr)) {
        if (!arr.length) { computed[k] = def.default != null ? def.default : 0; }
        else {
          var mx = -Infinity;
          for (var xi = 0; xi < arr.length; xi++) {
            var xv = Number(def.field ? arr[xi][def.field] : arr[xi]);
            if (isFinite(xv) && xv > mx) mx = xv;
          }
          computed[k] = isFinite(mx) ? mx : (def.default != null ? def.default : 0);
        }
      } else if (op === "avg" && Array.isArray(arr)) {
        if (!arr.length) { computed[k] = def.default != null ? def.default : 0; }
        else {
          var sum = 0;
          for (var ai = 0; ai < arr.length; ai++) sum += Number(def.field ? arr[ai][def.field] : arr[ai]) || 0;
          var av = sum / arr.length;
          computed[k] = def.round ? Math.round(av) : av;
        }
      } else if (op === "count" && Array.isArray(arr)) {
        computed[k] = arr.length;
      } else if (op === "countWhere" && Array.isArray(arr)) {
        var cnt = 0;
        for (var ci = 0; ci < arr.length; ci++) {
          var it = arr[ci];
          var fv = def.field ? it[def.field] : it;
          if (def.eq !== undefined && fv === resolveValue(def.eq, ctx)) cnt++;
          else if (def.lte !== undefined && Number(fv) <= Number(resolveValue(def.lte, ctx))) cnt++;
          else if (def.gte !== undefined && Number(fv) >= Number(resolveValue(def.gte, ctx))) cnt++;
        }
        computed[k] = cnt;
      } else if (op === "pct") {
        var num = Number(resolveValue(def.num, ctx)) || 0;
        var den = Number(resolveValue(def.den, ctx)) || 0;
        computed[k] = den > 0 ? Math.round((num / den) * 100) : (def.default != null ? def.default : 0);
      } else if (op === "at" && Array.isArray(arr)) {
        var idx = Number(resolveValue(def.index, ctx)) || 0;
        computed[k] = arr.length ? arr[((idx % arr.length) + arr.length) % arr.length] : (def.default || null);
      } else if (op === "find" && Array.isArray(arr)) {
        var target = resolveValue(def.eq, ctx);
        var found = null;
        for (var fi = 0; fi < arr.length; fi++) {
          if (arr[fi] && arr[fi][def.field] === target) { found = arr[fi]; break; }
        }
        computed[k] = found;
      } else if (op === "sort" && Array.isArray(arr)) {
        var by = String(resolveValue(def.by, ctx) || def.defaultBy || "");
        var dir = def.dirMap && def.dirMap[by] ? def.dirMap[by] : String(resolveValue(def.dir, ctx) || "asc");
        computed[k] = arr.slice().sort(function (a, b) {
          var va = Number(a[by]) || 0;
          var vb = Number(b[by]) || 0;
          return dir === "desc" ? (vb - va) : (va - vb);
        });
      } else if (op === "formatMoney") {
        var mv2 = Number(resolveValue(def.value, ctx)) || 0;
        computed[k] = (def.prefix || "¥") + Math.round(mv2).toLocaleString();
      } else if (op === "add") {
        computed[k] = (Number(resolveValue(def.a, ctx)) || 0) + (Number(resolveValue(def.b, ctx)) || 0);
      } else if (op === "ternary") {
        computed[k] = evalCond(def.cond, ctx) ? resolveValue(def.then, ctx) : resolveValue(def.else, ctx);
      }
    }
    return computed;
  }

  /* Safe Declarative Action Reducer */
  function resolveActionArg(arg, state, event) {
    if (arg == null) return arg;
    if (typeof arg === "string") {
      if (arg === "$payload") return clone(event.payload);
      if (arg === "$value") return event.value;
      if (arg === "$uid") return "it-" + (uidCounter++);
      if (/^\$payload\.[a-zA-Z0-9_.]+$/.test(arg)) return getPath(event.payload, arg.slice(9));
      if (/^\$state\.[a-zA-Z0-9_.]+$/.test(arg)) return getPath(state, arg.slice(7));
      if (arg.indexOf("$payload.") !== -1 || arg.indexOf("$state.") !== -1) {
        return arg
          .replace(/\$payload\.([a-zA-Z0-9_.]+)/g, function (_, p) { var v = getPath(event.payload, p); return v == null ? "" : String(v); })
          .replace(/\$state\.([a-zA-Z0-9_.]+)/g, function (_, p) { var v = getPath(state, p); return v == null ? "" : String(v); });
      }
      return arg;
    }
    if (Array.isArray(arg)) {
      return arg.map(function (x) { return resolveActionArg(x, state, event); });
    }
    if (typeof arg === "object") {
      var out = {};
      Object.keys(arg).forEach(function (k) {
        out[k] = resolveActionArg(arg[k], state, event);
      });
      return out;
    }
    return arg;
  }

  function applyDeclarativeAction(surface, actionName, event) {
    var effects = { mutated: false, surfacePatch: null, removeSelf: null, removeSource: false, whisper: null };
    if (!surface || !surface.actions || !surface.actions[actionName]) return effects;
    var ops = surface.actions[actionName];
    if (!Array.isArray(ops)) ops = [ops];
    if (!surface.state || typeof surface.state !== "object") surface.state = {};
    var st = surface.state;

    for (var i = 0; i < ops.length; i++) {
      var step = ops[i];
      if (!step || !step.op) continue;
      if (step.op === "set") {
        var v = resolveActionArg(step.value, st, event);
        if (step.asNumber) {
          var n = Number(v);
          if (!isFinite(n)) continue;
          if (typeof step.min === "number") n = Math.max(step.min, n);
          if (typeof step.max === "number") n = Math.min(step.max, n);
          v = Math.round(n);
        }
        setPath(st, step.path, v);
        effects.mutated = true;
      } else if (step.op === "toggle") {
        setPath(st, step.path, !getPath(st, step.path));
        effects.mutated = true;
      } else if (step.op === "toggleItem") {
        var arrT = getPath(st, step.list);
        if (Array.isArray(arrT)) {
          var matchVal = resolveActionArg(step.matchValue, st, event);
          for (var ti = 0; ti < arrT.length; ti++) {
            var hit = step.matchField === "$index" ? ti === Number(matchVal) : (arrT[ti] && arrT[ti][step.matchField] === matchVal);
            if (hit) { arrT[ti][step.field] = !arrT[ti][step.field]; effects.mutated = true; break; }
          }
        }
      } else if (step.op === "inc") {
        var curN = Number(getPath(st, step.path)) || 0;
        var delta = Number(resolveActionArg(step.by, st, event)) || 0;
        var nextN = curN + delta;
        if (typeof step.min === "number") nextN = Math.max(step.min, nextN);
        if (typeof step.max === "number") nextN = Math.min(step.max, nextN);
        setPath(st, step.path, nextN);
        effects.mutated = true;
      } else if (step.op === "cycle") {
        if (Array.isArray(step.values) && step.values.length) {
          var curV = getPath(st, step.path);
          var ci = step.values.indexOf(curV);
          setPath(st, step.path, step.values[(ci + 1) % step.values.length]);
          effects.mutated = true;
        } else if (step.lengthOf) {
          var listC = getPath(st, step.lengthOf);
          var len = Array.isArray(listC) ? listC.length : 0;
          if (len > 0) {
            var curI = Number(getPath(st, step.path)) || 0;
            var stepI = Number(resolveActionArg(step.step != null ? step.step : 1, st, event)) || 1;
            setPath(st, step.path, (((curI + stepI) % len) + len) % len);
            effects.mutated = true;
          }
        }
      } else if (step.op === "push") {
        var listP = getPath(st, step.list);
        if (!Array.isArray(listP)) { listP = []; setPath(st, step.list, listP); }
        var obj = resolveActionArg(step.value, st, event);
        if (step.requireField && (!obj || !String(obj[step.requireField] || "").trim())) continue;
        if (step.markFields && typeof obj === "object" && obj) {
          Object.keys(step.markFields).forEach(function (mk) { obj[mk] = resolveActionArg(step.markFields[mk], st, event); });
        }
        var exists = false;
        if (step.dedupeBy && obj && obj[step.dedupeBy] != null) {
          for (var di = 0; di < listP.length; di++) {
            if (listP[di] && listP[di][step.dedupeBy] === obj[step.dedupeBy]) {
              listP[di] = obj;
              exists = true;
              break;
            }
          }
        }
        if (!exists) {
          if (step.prepend) listP.unshift(obj);
          else listP.push(obj);
        }
        effects.mutated = true;
      } else if (step.op === "removeItem") {
        var listR = getPath(st, step.list);
        if (Array.isArray(listR)) {
          var rVal = resolveActionArg(step.matchValue, st, event);
          setPath(st, step.list, listR.filter(function (it, idx) {
            return step.matchField === "$index" ? idx !== Number(rVal) : !(it && it[step.matchField] === rVal);
          }));
          effects.mutated = true;
        }
      } else if (step.op === "patchSurface") {
        effects.surfacePatch = Object.assign(effects.surfacePatch || {}, resolveActionArg(step.patch, st, event));
        effects.mutated = true;
      } else if (step.op === "removeSelf") {
        effects.removeSelf = step.reason || "已移除卡片并归还空间";
      } else if (step.op === "removeSource") {
        effects.removeSource = true;
      } else if (step.op === "notify") {
        effects.whisper = resolveActionArg(step.text, st, event);
      }
    }
    return effects;
  }

  /* Declarative UI Tree -> HTML Renderer */
  function inlineStyle(obj, ctx) {
    if (!obj || typeof obj !== "object") return "";
    var out = [];
    Object.keys(obj).forEach(function (k) {
      var v = resolveValue(obj[k], ctx);
      if (v != null && v !== "") out.push(k + ":" + v);
    });
    return out.length ? ' style="' + esc(out.join(";")) + '"' : "";
  }

  function encodePayload(payload, ctx) {
    if (payload == null) return "";
    function walk(v) {
      if (v == null) return v;
      if (typeof v === "string" || (typeof v === "object" && !Array.isArray(v) && (v.ref || v.ternary))) {
        return resolveValue(v, ctx);
      }
      if (Array.isArray(v)) return v.map(walk);
      if (typeof v === "object") {
        var r = {};
        Object.keys(v).forEach(function (k) { r[k] = walk(v[k]); });
        return r;
      }
      return v;
    }
    return esc(JSON.stringify(walk(payload)));
  }

  function renderNode(node, ctx, surfaceId) {
    if (!node) return "";
    if (Array.isArray(node)) {
      return node.map(function (ch) { return renderNode(ch, ctx, surfaceId); }).join("");
    }
    if (node.when !== undefined && !evalCond(node.when, ctx)) return "";

    var t = node.type;

    if (t === "each") {
      var arr = resolveToken(node.from, ctx);
      if (!Array.isArray(arr) || arr.length === 0) {
        return node.empty ? renderNode(node.empty, ctx, surfaceId) : "";
      }
      return arr.map(function (it, idx) {
        var childCtx = { state: ctx.state, computed: ctx.computed, surface: ctx.surface, item: it, index: idx };
        return renderNode(node.render, childCtx, surfaceId);
      }).join("");
    }

    if (t === "stack") {
      var dir = node.dir === "row" ? "dir-row" : "dir-col";
      var st = Object.assign({}, node.style || {});
      if (node.gap != null) st.gap = typeof node.gap === "number" ? (node.gap + "px") : node.gap;
      if (node.pad != null) st.padding = typeof node.pad === "number" ? (node.pad + "px") : node.pad;
      if (node.align) st["align-items"] = node.align;
      if (node.justify) st["justify-content"] = node.justify;
      if (node.wrap) st["flex-wrap"] = "wrap";
      if (node.grow) st.flex = "1";
      if (node.fullHeight) st.height = "100%";
      return '<div class="ui-stack ' + dir + '"' + inlineStyle(st, ctx) + '>' + renderNode(node.children || [], ctx, surfaceId) + '</div>';
    }

    if (t === "grid") {
      var gst = Object.assign({}, node.style || {});
      gst["grid-template-columns"] = "repeat(" + (node.cols || 2) + ", minmax(0, 1fr))";
      if (node.gap != null) gst.gap = typeof node.gap === "number" ? (node.gap + "px") : node.gap;
      if (node.pad != null) gst.padding = typeof node.pad === "number" ? (node.pad + "px") : node.pad;
      if (node.grow) gst.flex = "1";
      return '<div class="ui-grid"' + inlineStyle(gst, ctx) + '>' + renderNode(node.children || [], ctx, surfaceId) + '</div>';
    }

    if (t === "box") {
      var bCls = "ui-box";
      var variant = resolveValue(node.variant, ctx);
      if (variant === "soft") bCls += " is-soft";
      else if (variant === "outline") bCls += " is-outline";
      else if (variant === "highlight") bCls += " is-highlight";
      else if (variant === "selected") bCls += " is-selected";
      var bst = Object.assign({}, node.style || {});
      if (node.pad != null) bst.padding = typeof node.pad === "number" ? (node.pad + "px") : node.pad;
      if (node.grow) bst.flex = "1";
      return '<div class="' + bCls + '"' + inlineStyle(bst, ctx) + '>' + renderNode(node.children || [], ctx, surfaceId) + '</div>';
    }

    if (t === "divider") return '<div class="ui-divider"></div>';
    if (t === "spacer") return '<div style="flex:1;"></div>';

    if (t === "text") {
      var val = resolveValue(node.value, ctx);
      var cls = "ui-text sz-" + (node.size || "sm") + " tone-" + (resolveValue(node.tone, ctx) || "fg");
      if (node.mono) cls += " is-mono";
      if (node.bold) cls += " is-bold";
      if (node.strike && evalCond(node.strike, ctx)) cls += " is-strike";
      if (node.truncate) cls += " is-trunc";
      return '<div class="' + cls + '"' + inlineStyle(node.style, ctx) + '>' + esc(val) + '</div>';
    }

    if (t === "badge") {
      var bTone = resolveValue(node.tone, ctx) || "";
      var bLabel = resolveValue(node.label, ctx);
      var cls2 = "ui-badge" + (bTone ? (" tone-" + bTone) : "") + (node.mono ? " is-mono" : "");
      return '<span class="' + cls2 + '">' + (node.dot ? '<span class="ui-badge-dot"></span>' : "") + esc(bLabel) + '</span>';
    }

    if (t === "orb") {
      return '<div class="ui-orb is-' + esc(node.variant || "sun") + '"' + inlineStyle(node.style, ctx) + '></div>';
    }

    if (t === "bar") {
      var pct = Math.max(0, Math.min(100, Number(resolveValue(node.pct, ctx)) || 0));
      var h = (node.h || 5) + "px";
      var bt = resolveValue(node.tone, ctx) || "accent";
      return '<div class="ui-bar-track" style="height:' + h + ';"><div class="ui-bar-fill tone-' + esc(bt) + (node.pulse ? " is-pulse" : "") + '" style="width:' + pct + '%;"></div></div>';
    }

    if (t === "ring") {
      var rPct = Math.max(4, Math.min(100, Number(resolveValue(node.pct, ctx)) || 0));
      var wHint = (ctx.surface && ctx.surface.w) || 88;
      var svgSz = Math.round(Math.max(58, Math.min(168, wHint * 0.76)));
      var dash = 176;
      var offset = (dash * (1 - rPct / 100)).toFixed(1);
      var rTone = resolveValue(node.tone, ctx) || "ok";
      var strokeVar = rTone === "ok" ? "var(--ok)" : rTone === "warn" ? "var(--warn)" : rTone === "violet" ? "var(--violet)" : "var(--accent)";
      var rAct = node.action ? (' data-ui-action="' + esc(node.action) + '" data-sid="' + esc(surfaceId) + '" data-ui-payload="' + encodePayload(node.payload, ctx) + '"') : "";
      return '<button class="ui-ring-btn"' + rAct + ' title="' + esc(resolveValue(node.title, ctx) || "") + '">' +
        '<svg width="' + svgSz + '" height="' + svgSz + '" viewBox="0 0 68 68" style="transform:rotate(-90deg);">' +
        '<circle cx="34" cy="34" r="28" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="5.5"></circle>' +
        '<circle cx="34" cy="34" r="28" fill="none" stroke="' + strokeVar + '" stroke-width="5.5" stroke-linecap="round" stroke-dasharray="176" stroke-dashoffset="' + offset + '"></circle></svg>' +
        '<div class="ui-ring-center"><span class="ui-text sz-sm is-mono is-bold">' + esc(resolveValue(node.value, ctx)) + '</span>' +
        '<span class="ui-text sz-xs is-mono tone-' + esc(rTone) + '">' + esc(resolveValue(node.sub, ctx)) + '</span></div></button>';
    }

    if (t === "toggle") {
      var checked = evalCond(node.checked, ctx);
      var tTone = resolveValue(node.tone, ctx) || "accent";
      var tLabel = resolveValue(node.label, ctx);
      var tSub = resolveValue(checked ? (node.subOn || node.sub) : (node.subOff || node.sub), ctx);
      return '<button class="ui-toggle-tile tone-' + esc(tTone) + (checked ? " is-on" : "") + '" data-ui-action="' + esc(node.action || "toggle") + '" data-sid="' + esc(surfaceId) + '" data-ui-payload="' + encodePayload(node.payload, ctx) + '">' +
        '<span class="ui-toggle-orb">' + esc(resolveValue(node.icon, ctx) || "●") + '</span>' +
        '<div><div class="ui-text sz-sm is-bold">' + esc(tLabel) + '</div><div class="ui-text sz-xs tone-dim">' + esc(tSub) + '</div></div></button>';
    }

    if (t === "button") {
      var v = resolveValue(node.variant, ctx) || "chip";
      var isAct = node.active !== undefined && evalCond(node.active, ctx);
      var bStyle = Object.assign({}, node.style || {});
      if (node.grow) bStyle.flex = "1";
      var inner = node.children
        ? renderNode(node.children, ctx, surfaceId)
        : ((node.icon ? '<span>' + esc(resolveValue(node.icon, ctx)) + '</span>' : "") +
           '<span class="' + (node.truncate ? "ui-text is-trunc" : "") + '">' + esc(resolveValue(node.label, ctx)) + '</span>' +
           (node.sub ? '<span class="ui-text sz-xs tone-dim">' + esc(resolveValue(node.sub, ctx)) + '</span>' : ""));
      return '<button class="ui-btn v-' + esc(v) + (isAct ? " is-active" : "") + '"' +
        inlineStyle(bStyle, ctx) +
        ' data-ui-action="' + esc(node.action || "") + '" data-sid="' + esc(surfaceId) + '"' +
        ' data-ui-payload="' + encodePayload(node.payload, ctx) + '">' + inner + '</button>';
    }

    if (t === "input") {
      var iv = resolveValue(node.value, ctx);
      var ist = Object.assign({}, node.style || {});
      if (node.width) ist.width = typeof node.width === "number" ? (node.width + "px") : node.width;
      if (node.grow) ist.flex = "1";
      return '<input class="ui-input' + (node.mono ? " is-mono" : "") + '" type="' + esc(node.inputType || "text") + '"' +
        inlineStyle(ist, ctx) +
        ' value="' + esc(iv == null ? "" : iv) + '"' +
        ' placeholder="' + esc(resolveValue(node.placeholder, ctx) || "") + '"' +
        ' data-sid="' + esc(surfaceId) + '"' +
        (node.name ? (' data-ui-field="' + esc(node.name) + '"') : "") +
        (node.submitAction ? (' data-ui-submit="' + esc(node.submitAction) + '"') : "") +
        (node.changeAction ? (' data-ui-change="' + esc(node.changeAction) + '"') : "") + ' />';
    }

    if (t === "code") {
      return '<pre class="ui-code">' + esc(resolveValue(node.value, ctx)) + '</pre>';
    }

    return "";
  }

  function renderSurfaceBody(surface) {
    var computed = computeDerivations(surface.state || {}, surface.computed, {
      id: surface.id,
      w: surface.w,
      h: surface.h,
      pinned: surface.pinned,
      title: surface.title
    });
    var ctx = { state: surface.state || {}, computed: computed, surface: surface };
    if (surface.capsule) {
      if (surface.capsuleView) return renderNode(surface.capsuleView, ctx, surface.id);
      return '<div class="ui-stack dir-row" style="padding:10px 12px;height:100%;align-items:center;justify-content:space-between;gap:8px;">' +
        '<div class="ui-stack dir-col" style="gap:1px;flex:1;"><div class="ui-text sz-sm is-bold is-trunc">' + esc(surface.title || surface.id) + '</div>' +
        '<div class="ui-text sz-xs tone-dim">胶囊态 · 双击展开</div></div>' +
        '<button class="ui-btn v-chip" data-host-act="toggle-capsule" data-sid="' + esc(surface.id) + '">展开</button></div>';
    }
    return renderNode(surface.view, ctx, surface.id);
  }

  root.AmbientRenderer = {
    esc: esc,
    clone: clone,
    computeDerivations: computeDerivations,
    applyDeclarativeAction: applyDeclarativeAction,
    renderSurfaceBody: renderSurfaceBody
  };
})(typeof window !== "undefined" ? window : globalThis);
