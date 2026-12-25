export const FREE_RUNTIME_CSS = `  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #101418; }
  body { font-family: "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; }
  #root { position: relative; width: 100vw; height: 100vh; overflow: hidden; }
  #stage { position: absolute; inset: 0; overflow: hidden; }
  #captions { position: absolute; left: 0; right: 0; bottom: 0; height: 36%; overflow: hidden; }`

export const FREE_RUNTIME_SCRIPT = `(function () {
  'use strict';
  function __Fragment() {}
  function __h(type, props) {
    var merged = {};
    if (props) {
      for (var key in props) {
        if (Object.prototype.hasOwnProperty.call(props, key)) merged[key] = props[key];
      }
    }
    var children = [];
    for (var i = 2; i < arguments.length; i += 1) children.push(arguments[i]);
    if (children.length > 0) {
      merged.children = children.length === 1 ? children[0] : children;
    }
    return { type: type, props: merged };
  }
  function AbsoluteFill(props) {
    var base = {
      position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
      width: '100%', height: '100%', display: 'flex', flexDirection: 'column'
    };
    var extra = props && props.style ? props.style : {};
    var style = {};
    var key;
    for (key in base) style[key] = base[key];
    for (key in extra) style[key] = extra[key];
    var next = {};
    if (props) {
      for (key in props) {
        if (Object.prototype.hasOwnProperty.call(props, key)) next[key] = props[key];
      }
    }
    next.style = style;
    return __h('div', next);
  }
  function clampValue(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }
  function interpolate(input, inputRange, outputRange, options) {
    if (!Array.isArray(inputRange) || !Array.isArray(outputRange) ||
        inputRange.length < 2 || inputRange.length !== outputRange.length) {
      throw new Error('interpolate ranges invalid');
    }
    var opts = options && typeof options === 'object' ? options : {};
    var clampMode = options === 'clamp' || (opts.extrapolateLeft === 'clamp' && opts.extrapolateRight === 'clamp');
    var x = Number(input);
    var start = inputRange[0];
    var end = inputRange[inputRange.length - 1];
    if (x <= start) {
      if (clampMode || opts.extrapolateLeft === 'clamp') return outputRange[0];
    }
    if (x >= end) {
      if (clampMode || opts.extrapolateRight === 'clamp') return outputRange[outputRange.length - 1];
    }
    var index = 0;
    for (var i = 0; i < inputRange.length - 1; i += 1) {
      if (x >= inputRange[i] && x <= inputRange[i + 1]) { index = i; break; }
      if (x < inputRange[0]) { index = 0; break; }
      if (x > inputRange[i + 1]) index = i;
    }
    var in0 = inputRange[index];
    var in1 = inputRange[index + 1];
    var out0 = outputRange[index];
    var out1 = outputRange[index + 1];
    var ratio = in1 === in0 ? 0 : (x - in0) / (in1 - in0);
    var easing = opts.easing || (clampMode ? opts.easing : undefined);
    if (typeof easing === 'function') ratio = easing(ratio);
    if (typeof out0 === 'number' && typeof out1 === 'number') {
      return out0 + ratio * (out1 - out0);
    }
    return ratio < 0.5 ? out0 : out1;
  }
  function makeBezier(x1, y1, x2, y2) {
    return function (t) {
      var u = 1 - t;
      var a = u * u * u;
      var b = 3 * u * u * t;
      var c = 3 * u * t * t;
      var d = t * t * t;
      return a * 0 + b * y1 + c * y2 + d * 1;
    };
  }
  var Easing = {
    linear: function (t) { return t; },
    ease: makeBezier(0.25, 0.1, 0.25, 1),
    bezier: makeBezier,
    quad: function (t) { return t * t; },
    cubic: function (t) { return t * t * t; },
    sin: function (t) { return 1 - Math.cos((t * Math.PI) / 2); },
    circle: function (t) { return 1 - Math.sqrt(1 - Math.min(1, t * t)); },
    exp: function (t) { return t === 0 ? 0 : Math.pow(2, 10 * (t - 1)); },
    bounce: function (t) {
      if (t < 1 / 2.75) return 7.5625 * t * t;
      if (t < 2 / 2.75) { var a = t - 1.5 / 2.75; return 7.5625 * a * a + 0.75; }
      if (t < 2.5 / 2.75) { var b = t - 2.25 / 2.75; return 7.5625 * b * b + 0.9375; }
      var c = t - 2.625 / 2.75;
      return 7.5625 * c * c + 0.984375;
    },
    back: function (t) {
      var s = 1.70158;
      return t * t * ((s + 1) * t - s);
    },
    elastic: function (t) {
      if (t === 0 || t === 1) return t;
      return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * ((2 * Math.PI) / 3));
    },
    in: function (fn) { return function (t) { return fn(t); }; },
    out: function (fn) { return function (t) { return 1 - fn(1 - t); }; },
    inOut: function (fn) {
      return function (t) {
        return t < 0.5 ? fn(2 * t) / 2 : 1 - fn(2 - 2 * t) / 2;
      };
    }
  };
  function spring(input) {
    var frame = Number(input && input.frame !== undefined ? input.frame : 0);
    var fps = Number(input && input.fps !== undefined ? input.fps : 30);
    var from = input && input.from !== undefined ? Number(input.from) : 0;
    var to = input && input.to !== undefined ? Number(input.to) : 1;
    var config = (input && input.config) || {};
    var damping = Number(config.damping !== undefined ? config.damping : 10);
    var stiffness = Number(config.stiffness !== undefined ? config.stiffness : 100);
    var mass = Number(config.mass !== undefined ? config.mass : 1);
    var t = frame / Math.max(1, fps);
    if (t <= 0) return from;
    var w0 = Math.sqrt(stiffness / Math.max(0.001, mass));
    var zeta = damping / (2 * Math.sqrt(stiffness * Math.max(0.001, mass)));
    var value;
    if (zeta < 1) {
      var wd = w0 * Math.sqrt(1 - zeta * zeta);
      value = 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
    } else {
      value = 1 - Math.exp(-w0 * t) * (1 + w0 * t);
    }
    return from + (to - from) * clampValue(value, -1, 2);
  }
  var React = { Fragment: __Fragment };

  var SVG_TAGS = {
    svg: 1, defs: 1, linearGradient: 1, radialGradient: 1, stop: 1, pattern: 1, clipPath: 1,
    mask: 1, filter: 1, feGaussianBlur: 1, feOffset: 1, feFlood: 1, feComposite: 1, feBlend: 1,
    feColorMatrix: 1, feMerge: 1, feMergeNode: 1, feDropShadow: 1, feTurbulence: 1,
    feDisplacementMap: 1, feComponentTransfer: 1, feFuncR: 1, feFuncG: 1, feFuncB: 1, feFuncA: 1,
    feMorphology: 1, g: 1, path: 1, circle: 1, ellipse: 1, rect: 1, polygon: 1, polyline: 1,
    line: 1, text: 1, tspan: 1, textPath: 1, use: 1, symbol: 1, marker: 1, title: 1, desc: 1
  };
  var UNITLESS = {
    opacity: 1, zIndex: 1, fontWeight: 1, lineHeight: 1, flex: 1, flexGrow: 1, flexShrink: 1,
    order: 1, zoom: 1, scale: 1, columnCount: 1, fillOpacity: 1, strokeOpacity: 1, strokeWidth: 1,
    strokeMiterlimit: 1, floodOpacity: 1, stopOpacity: 1, animationIterationCount: 1
  };
  var SVG_ATTRS = {
    viewBox: 1, preserveAspectRatio: 1, gradientUnits: 1, gradientTransform: 1, patternUnits: 1,
    patternContentUnits: 1, patternTransform: 1, clipPathUnits: 1, maskUnits: 1, maskContentUnits: 1,
    filterUnits: 1, primitiveUnits: 1, markerWidth: 1, markerHeight: 1, refX: 1, refY: 1,
    markerUnits: 1, stdDeviation: 1, baseFrequency: 1, numOctaves: 1, tableValues: 1,
    stitchTiles: 1, surfaceScale: 1, specularConstant: 1, specularExponent: 1, diffuseConstant: 1,
    kernelMatrix: 1, targetX: 1, targetY: 1, edgeMode: 1, operator: 1, xChannelSelector: 1,
    yChannelSelector: 1, spreadMethod: 1, startOffset: 1, textLength: 1, lengthAdjust: 1
  };
  function kebab(name) {
    if (SVG_ATTRS[name]) return name;
    return name.replace(/[A-Z]/g, function (letter) { return '-' + letter.toLowerCase(); });
  }
  function applyStyle(el, style) {
    if (!style || typeof style !== 'object') return;
    for (var key in style) {
      if (!Object.prototype.hasOwnProperty.call(style, key)) continue;
      var value = style[key];
      if (value === null || value === undefined || value === false) continue;
      var text = typeof value === 'number' && value !== 0 && !UNITLESS[key] ? String(value) + 'px' : String(value);
      if (key.indexOf('--') === 0) el.style.setProperty(key, text);
      else {
        try { el.style[key] = text; } catch (error) { el.style.setProperty(kebab(key), text); }
      }
    }
  }
  function applyProps(el, props, isSvg) {
    if (!props) return;
    for (var key in props) {
      if (!Object.prototype.hasOwnProperty.call(props, key)) continue;
      if (key === 'children' || key === 'key' || key === 'ref') continue;
      var value = props[key];
      if (value === null || value === undefined || value === false) continue;
      if (key === 'style') { applyStyle(el, value); continue; }
      if (key === 'className') { el.setAttribute('class', String(value)); continue; }
      if (key === 'htmlFor') { el.setAttribute('for', String(value)); continue; }
      if (key === 'dangerouslySetInnerHTML' || typeof value === 'object') continue;
      var attr = isSvg ? kebab(key) : key;
      el.setAttribute(attr, value === true ? '' : String(value));
    }
  }
  function createNode(vnode, doc, inheritedSvg) {
    if (vnode === null || vnode === undefined || vnode === false || vnode === true) {
      return doc.createDocumentFragment();
    }
    if (typeof vnode === 'string' || typeof vnode === 'number') {
      return doc.createTextNode(String(vnode));
    }
    if (Array.isArray(vnode)) {
      var fragment = doc.createDocumentFragment();
      for (var i = 0; i < vnode.length; i += 1) appendNode(fragment, vnode[i], doc, inheritedSvg);
      return fragment;
    }
    if (typeof vnode !== 'object' || !vnode.type) return doc.createDocumentFragment();
    if (typeof vnode.type === 'function') {
      var props = vnode.props || {};
      if (vnode.type === __Fragment) {
        var frag = doc.createDocumentFragment();
        appendNode(frag, props.children, doc, inheritedSvg);
        return frag;
      }
      return createNode(vnode.type(props), doc, inheritedSvg);
    }
    var tag = String(vnode.type);
    var isSvg = inheritedSvg || tag === 'svg' || SVG_TAGS[tag] === 1;
    var el = isSvg ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag);
    applyProps(el, vnode.props, isSvg);
    appendNode(el, vnode.props ? vnode.props.children : null, doc, isSvg);
    return el;
  }
  function appendNode(parent, vnode, doc, inheritedSvg) {
    if (vnode === null || vnode === undefined || vnode === false || vnode === true) return;
    var node = createNode(vnode, doc, inheritedSvg);
    if (node) parent.appendChild(node);
  }
  function mediaNode() {
    return __h('div', {
      style: {
        position: 'absolute', top: '330px', left: '120px', right: '120px', bottom: '400px',
        borderRadius: '28px', border: '3px dashed #6b5f4b', backgroundColor: '#e6dcc8',
        color: '#6b5f4b', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '38px', fontWeight: 700, letterSpacing: '4px'
      }
    }, '书页素材');
  }
  function captionAt(frame) {
    var list = Array.isArray(window.__FREE_CAPTIONS__) ? window.__FREE_CAPTIONS__ : [];
    var current = '';
    for (var i = 0; i < list.length; i += 1) {
      var item = list[i];
      if (frame >= item.from && frame < item.to) { current = item.text; break; }
      if (item.from <= frame) current = item.text;
    }
    return current;
  }
  function renderFreeFrame(frame) {
    var exportsObj = window.__FRAGMENT_EXPORTS__;
    if (!exportsObj || typeof exportsObj.Creative !== 'function' ||
        typeof exportsObj.CaptionArt !== 'function') {
      throw new Error('fragment exports missing');
    }
    var fps = Number(window.__FREE_FPS__) || 30;
    var f = Number(frame);
    var t = f / fps;
    var stage = document.getElementById('stage');
    var captions = document.getElementById('captions');
    stage.replaceChildren();
    captions.replaceChildren();
    var creative = exportsObj.Creative({ media: mediaNode(), f: f, t: t, fps: fps });
    appendNode(stage, creative, document, false);
    var caption = exportsObj.CaptionArt({ children: captionAt(f), f: f, t: t, fps: fps });
    appendNode(captions, caption, document, false);
    return true;
  }
  window.__h = __h;
  window.__Fragment = __Fragment;
  window.React = React;
  window.AbsoluteFill = AbsoluteFill;
  window.interpolate = interpolate;
  window.spring = spring;
  window.Easing = Easing;
  window.renderFreeFrame = renderFreeFrame;
})();`
