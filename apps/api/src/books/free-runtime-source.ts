import {
  ALLOWED_TAGS,
  FORBIDDEN_ATTRIBUTE_PATTERN,
  ANCHOR_ATTRIBUTE_PATTERN,
  FORBIDDEN_STRING_PATTERN,
} from '../render/ast-rules.ts'

export const FREE_RUNTIME_CSS = `  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #101418; }
  body { font-family: "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; }
  #root { position: relative; width: 100vw; height: 100vh; overflow: hidden; }
  #stage { position: absolute; inset: 0; overflow: hidden; }
  #captions { position: absolute; inset: 0; overflow: hidden; clip-path: inset(64% 0 0); pointer-events: none; }`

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
  var allowedTags = new Set(${JSON.stringify([...ALLOWED_TAGS])});
  var blockedAttribute = ${FORBIDDEN_ATTRIBUTE_PATTERN};
  var anchor = ${ANCHOR_ATTRIBUTE_PATTERN};
  var blockedValue = ${FORBIDDEN_STRING_PATTERN};
  function applyStyle(el, style) {
    if (!style || typeof style !== 'object') return;
    for (var key in style) {
      if (!Object.prototype.hasOwnProperty.call(style, key)) continue;
      var value = style[key];
      if (value === null || value === undefined || value === false) continue;
      var text = typeof value === 'number' && value !== 0 && !UNITLESS[key] ? String(value) + 'px' : String(value);
      if (blockedValue.test(text)) throw new Error('invalid style');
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
      if (blockedAttribute.test(key) || (anchor.test(key) && !String(value).startsWith('#'))) throw new Error('invalid attribute');
      if (key === 'style') { applyStyle(el, value); continue; }
      if (key === 'className') { el.setAttribute('class', String(value)); continue; }
      if (key === 'htmlFor') { el.setAttribute('for', String(value)); continue; }
      if (key === 'dangerouslySetInnerHTML' || typeof value === 'object') continue;
      var attr = isSvg ? kebab(key) : key;
      el.setAttribute(attr, value === true ? '' : String(value));
    }
  }
  function createNode(vnode, doc, inheritedSvg) {
    if (vnode === mediaSlot) return pageLayer();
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
    if (!allowedTags.has(tag.toLowerCase())) throw new Error('invalid element');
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
  var pages = new Map();
  // The fragment can position this slot, but it never receives the Image or its source.
  var mediaSlot = Object.freeze({});
  var currentPage;
  window.installFreePage = async function(number, bytes) {
    var image = new Image();
    image.src = 'data:image/jpeg;base64,' + bytes;
    await image.decode();
    pages.set(number, image);
    return true;
  };
  function pageLayer() {
    var box = document.createElement('div');
    if (!currentPage) return box;
    var image = currentPage.image;
    var shot = currentPage.shot;
    // Keep the full page visible. Only its camera move follows the directed action window.
    var t = clampValue((currentPage.f - shot.s.at) / Math.max(1, shot.s.hold - 1), 0, 1);
    var motion = shot.movement;
    var shift = (t - 0.5) * 3;
    var x = motion === 'left' ? -shift : motion === 'right' ? shift : 0;
    var y = motion === 'up' ? -shift : motion === 'down' ? shift : 0;
    var scale = motion === 'push' ? 1 + t * .04 : motion === 'pull' ? 1.04 - t * .04 : 1;
    applyStyle(box, {position:'fixed', inset:0, overflow:'hidden', background:shot.s.palette.paper || '#f5f2ed'});
    applyStyle(image, {position:'absolute', width:'94%', height:'80%', left:'3%', top:'5%', objectFit:'contain',
      transform:'translate('+x+'%,'+y+'%) scale('+scale+')'});
    box.appendChild(image);
    if (shot.s.printedPage) {
      var label = document.createElement('span');
      label.textContent = '第 ' + shot.s.printedPage + ' 页';
      applyStyle(label, {position:'absolute',top:'2%',right:'6%',padding:'8px 20px',fontSize:40,fontWeight:800,
        color:shot.s.palette.pop || '#ffe176',background:shot.s.palette.ink || '#19242e'});
      box.appendChild(label);
    }
    return box;
  }
  function clock(frame, span) {
    var f = frame - span.from;
    var duration = span.to - span.from;
    return {f:f, duration:duration, t:f/Math.max(1,duration-1), fps:window.__FREE_FPS__,
      globalFrame:frame, progress:frame/Math.max(1,window.__FREE_FRAMES__-1)};
  }
  function captionProps(cue,index,shot,frame) {
    var text = cue.text;
    var keyword = shot && text.includes(shot.s.keyword) ? shot.s.keyword : '';
    var width = Array.from(text).reduce(function(n,c){return n+(c.charCodeAt(0) < 256 ? 0.66 : 1);},0);
    var size = Math.min(width<=5?103:94,Math.floor(881/Math.max(1,width+.24)));
    var at = keyword ? text.indexOf(keyword) : 0;
    var accentAt = Math.max(0,Math.min(cue.to-cue.from-4,Math.round((cue.to-cue.from)*at/text.length)));
    var timing = clock(frame,cue);
    var palette = shot ? shot.s.palette : {};
    var plain = !shot || shot.s.caption === 'plain';
    var partner = shot && shot.s.caption === 'partner';
    var highlight = timing.f >= accentAt ? (palette.pop || '#ffe176') : 'inherit';
    var letters = keyword ? [
      text.slice(0,at), __h('span',{style:{color:highlight}},keyword), text.slice(at+keyword.length)
    ] : text;
    var body = __h('div',{style:{position:'absolute',top:'70%',width:'100%',height:'10%',display:'flex',
      justifyContent:'center',alignItems:'center',transform:'translateY('+Math.max(0,12-timing.f*3)+'px)'}},
      __h('span',{style:{fontSize:size,fontWeight:900,lineHeight:1.28,whiteSpace:'nowrap',color:'#fffefb',
        padding:plain?0:'6px 24px',borderRadius:partner?36:12,borderBottom:partner?'7px solid '+(palette.pop||'#ffe176'):'none',background:plain?'transparent':palette.ink||'#19242e',
        WebkitTextStroke:Math.round(size*.1)+'px #181714',paintOrder:'stroke fill',textShadow:'0 4px 8px #1119'}},letters));
    return Object.assign(timing,{index:index,text:text,keyword:keyword,size:size,accentAt:accentAt,hero:false,
      role:'page',layout:shot?shot.captionLayout:'plain',children:body});
  }
  function renderFreeFrame(frame) {
    var art = window.__FRAGMENT_EXPORTS__;
    var film = window.__FREE_FILM__;
    var i = film.findIndex(function(x){return x.scene.from<=frame && frame<x.scene.to;});
    var shot = film[i];
    var timing = clock(frame,shot?shot.scene:{from:0,to:window.__FREE_FRAMES__});
    currentPage = shot ? {image:pages.get(shot.scene.page),shot:shot,f:timing.f} : null;
    if (film.length && (!currentPage || !currentPage.image)) throw new Error('missing page');
    var stage = document.getElementById('stage');
    var captions = document.getElementById('captions');
    stage.replaceChildren();
    captions.replaceChildren();
    var creative = art.Creative(Object.assign(timing,{media:mediaSlot,s:shot?shot.s:null,i:Math.max(0,i),
      prev:i>0?film[i-1].s:null,total:film.length||1}));
    appendNode(stage,creative,document,false);
    if (currentPage) {
      var bounds = currentPage.image.getBoundingClientRect();
      if (!stage.contains(currentPage.image) || !bounds.width || !bounds.height) throw new Error('missing media');
    }
    var cues=window.__FREE_CAPTIONS__;
    var index=cues.findIndex(function(c){return c.from<=frame && frame<c.to;});
    if(index>=0) {
      var cue=cues[index];
      var owner=film.find(function(x){return x.scene.from<=cue.from && cue.from<x.scene.to;});
      appendNode(captions,art.CaptionArt(captionProps(cue,index,owner,frame)),document,false);
    }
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
