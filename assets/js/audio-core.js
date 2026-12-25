/* Audio Tools Hub core sample math. Pure functions, browser + Node testable.
   Audio data shape: { channels: [Float32Array, ...], sampleRate: number } */
(function (root) {
  "use strict";
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function duration(a) { return a.channels[0].length / a.sampleRate; }
  function formatBytes(n) {
    if (!isFinite(n) || n < 0) return "0 B";
    var u = ["B", "KB", "MB", "GB"], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(2)) + " " + u[i];
  }
  function formatTime(s) {
    if (!isFinite(s) || s < 0) s = 0;
    var m = Math.floor(s / 60), sec = s - m * 60;
    return m + ":" + (sec < 10 ? "0" : "") + sec.toFixed(1);
  }
  function parseTime(str) {
    if (typeof str === "number") return str;
    str = String(str || "").trim();
    if (!str) return NaN;
    if (str.indexOf(":") >= 0) {
      var p = str.split(":").map(Number);
      if (p.some(isNaN)) return NaN;
      return p.reduce(function (acc, v) { return acc * 60 + v; }, 0);
    }
    return Number(str);
  }
  function clone(a) {
    return { sampleRate: a.sampleRate, channels: a.channels.map(function (c) { return new Float32Array(c); }) };
  }
  function trim(a, startSec, endSec) {
    var sr = a.sampleRate, len = a.channels[0].length;
    var s = clamp(Math.round(startSec * sr), 0, len);
    var e = clamp(Math.round(endSec * sr), s, len);
    if (e - s < 1) throw new Error("Selected section is empty. Move the end marker after the start marker.");
    return { sampleRate: sr, channels: a.channels.map(function (c) { return c.slice(s, e); }) };
  }
  function merge(list) {
    if (!list.length) throw new Error("Add at least one audio file.");
    var sr = list[0].sampleRate;
    var nCh = Math.max.apply(null, list.map(function (a) { return a.channels.length; }));
    var total = list.reduce(function (t, a) {
      return t + Math.round(a.channels[0].length * sr / a.sampleRate);
    }, 0);
    var out = [];
    for (var c = 0; c < nCh; c++) out.push(new Float32Array(total));
    var pos = 0;
    list.forEach(function (a) {
      var conv = resample(a, sr);
      for (var c2 = 0; c2 < nCh; c2++) {
        var src = conv.channels[Math.min(c2, conv.channels.length - 1)];
        out[c2].set(src, pos);
      }
      pos += conv.channels[0].length;
    });
    return { sampleRate: sr, channels: out };
  }
  function resample(a, targetRate) {
    if (a.sampleRate === targetRate) return clone(a);
    var ratio = targetRate / a.sampleRate;
    var newLen = Math.max(1, Math.round(a.channels[0].length * ratio));
    var channels = a.channels.map(function (ch) {
      var out = new Float32Array(newLen);
      for (var i = 0; i < newLen; i++) {
        var x = i / ratio, i0 = Math.floor(x), i1 = Math.min(i0 + 1, ch.length - 1);
        out[i] = ch[i0] + (ch[i1] - ch[i0]) * (x - i0);
      }
      return out;
    });
    return { sampleRate: targetRate, channels: channels };
  }
  /* Speed change by resampling: factor 2 = twice as fast, pitch rises.
     This is honest resampling, labelled as such in the UI. */
  function speed(a, factor) {
    if (!(factor > 0)) throw new Error("Speed must be greater than 0.");
    var out = resample(a, Math.round(a.sampleRate / factor));
    out.sampleRate = a.sampleRate;
    return out;
  }
  function gain(a, factor, normalize) {
    var peak = 0;
    a.channels.forEach(function (c) {
      for (var i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
    });
    var g = factor;
    if (normalize && peak > 0) g = Math.min(g, 0.99 / peak);
    var clipped = 0;
    var channels = a.channels.map(function (c) {
      var out = new Float32Array(c.length);
      for (var i = 0; i < c.length; i++) {
        var v = c[i] * g;
        if (v > 1 || v < -1) clipped++;
        out[i] = clamp(v, -1, 1);
      }
      return out;
    });
    return { audio: { sampleRate: a.sampleRate, channels: channels }, peakBefore: peak, appliedGain: g, clippedSamples: clipped };
  }
  function reverse(a) {
    return { sampleRate: a.sampleRate, channels: a.channels.map(function (c) {
      var out = new Float32Array(c.length);
      for (var i = 0; i < c.length; i++) out[i] = c[c.length - 1 - i];
      return out;
    }) };
  }
  function fade(a, fadeInSec, fadeOutSec) {
    var out = clone(a), len = out.channels[0].length, sr = a.sampleRate;
    var fi = Math.min(len, Math.round(fadeInSec * sr));
    var fo = Math.min(len, Math.round(fadeOutSec * sr));
    out.channels.forEach(function (c) {
      for (var i = 0; i < fi; i++) c[i] *= i / fi;
      for (var j = 0; j < fo; j++) c[len - 1 - j] *= j / fo;
    });
    return out;
  }
  function loop(a, times) {
    times = Math.max(1, Math.floor(times));
    var len = a.channels[0].length;
    return { sampleRate: a.sampleRate, channels: a.channels.map(function (c) {
      var out = new Float32Array(len * times);
      for (var t = 0; t < times; t++) out.set(c, t * len);
      return out;
    }) };
  }
  function toMono(a) {
    if (a.channels.length === 1) return clone(a);
    var len = a.channels[0].length, out = new Float32Array(len);
    for (var i = 0; i < len; i++) {
      var s = 0;
      for (var c = 0; c < a.channels.length; c++) s += a.channels[c][i];
      out[i] = s / a.channels.length;
    }
    return { sampleRate: a.sampleRate, channels: [out] };
  }
  /* Remove silent regions. thresholdDb e.g. -40. Keeps padSec around sound. */
  function removeSilence(a, thresholdDb, minSilenceSec, padSec) {
    var thr = Math.pow(10, thresholdDb / 20);
    var sr = a.sampleRate, len = a.channels[0].length;
    var loud = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      for (var c = 0; c < a.channels.length; c++) {
        if (Math.abs(a.channels[c][i]) >= thr) { loud[i] = 1; break; }
      }
    }
    var anyLoud = false;
    for (var q = 0; q < len; q++) if (loud[q]) { anyLoud = true; break; }
    if (!anyLoud) throw new Error("No sound above the threshold was found. Lower the threshold (for example -50 dB) and try again.");
    var minSil = Math.round(minSilenceSec * sr), pad = Math.round(padSec * sr);
    var keep = new Uint8Array(len), i2 = 0;
    while (i2 < len) {
      if (loud[i2]) { keep[i2] = 1; i2++; continue; }
      var j = i2;
      while (j < len && !loud[j]) j++;
      if (j - i2 < minSil) { for (var k = i2; k < j; k++) keep[k] = 1; }
      else {
        for (var k2 = i2; k2 < Math.min(j, i2 + pad); k2++) keep[k2] = 1;
        for (var k3 = Math.max(i2, j - pad); k3 < j; k3++) keep[k3] = 1;
      }
      i2 = j;
    }
    var kept = 0;
    for (var n = 0; n < len; n++) kept += keep[n];
    if (kept === 0) throw new Error("No sound above the threshold was found. Lower the threshold (for example -50 dB) and try again.");
    var channels = a.channels.map(function (ch) {
      var out = new Float32Array(kept), p = 0;
      for (var i3 = 0; i3 < len; i3++) if (keep[i3]) out[p++] = ch[i3];
      return out;
    });
    return { audio: { sampleRate: sr, channels: channels }, removedSec: (len - kept) / sr };
  }
  function peaks(a, buckets) {
    var len = a.channels[0].length, out = [];
    var per = Math.max(1, Math.floor(len / buckets));
    for (var b = 0; b < buckets; b++) {
      var mn = 0, mx = 0, start = b * per, end = Math.min(len, start + per);
      for (var i = start; i < end; i++) {
        for (var c = 0; c < a.channels.length; c++) {
          var v = a.channels[c][i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      out.push([mn, mx]);
    }
    return out;
  }
  function encodeWAV(a) {
    var nCh = a.channels.length, len = a.channels[0].length;
    var bytes = 44 + len * nCh * 2;
    var buf = new ArrayBuffer(bytes), v = new DataView(buf);
    function wstr(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    wstr(0, "RIFF"); v.setUint32(4, bytes - 8, true); wstr(8, "WAVE");
    wstr(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, nCh, true); v.setUint32(24, a.sampleRate, true);
    v.setUint32(28, a.sampleRate * nCh * 2, true); v.setUint16(32, nCh * 2, true);
    v.setUint16(34, 16, true); wstr(36, "data"); v.setUint32(40, len * nCh * 2, true);
    var off = 44;
    for (var i = 0; i < len; i++) {
      for (var c = 0; c < nCh; c++) {
        var s = clamp(a.channels[c][i], -1, 1);
        v.setInt16(off, s < 0 ? s * 32768 : s * 32767, true);
        off += 2;
      }
    }
    return buf;
  }
  /* Minimal 16-bit PCM WAV decoder (for tests + recorder fallback). */
  function decodeWAV(buf) {
    var v = new DataView(buf);
    function rstr(off, n) { var s = ""; for (var i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(off + i)); return s; }
    if (rstr(0, 4) !== "RIFF" || rstr(8, 4) !== "WAVE") throw new Error("Not a WAV file.");
    var nCh = v.getUint16(22, true), sr = v.getUint32(24, true), bits = v.getUint16(34, true);
    if (bits !== 16) throw new Error("Only 16-bit WAV is supported by the test decoder.");
    var off = 12, dataOff = -1, dataLen = 0;
    while (off + 8 <= buf.byteLength) {
      var id = rstr(off, 4), size = v.getUint32(off + 4, true);
      if (id === "data") { dataOff = off + 8; dataLen = size; break; }
      off += 8 + size + (size % 2);
    }
    if (dataOff < 0) throw new Error("WAV data chunk not found.");
    var frames = Math.floor(dataLen / (nCh * 2));
    var channels = [];
    for (var c = 0; c < nCh; c++) channels.push(new Float32Array(frames));
    for (var i = 0; i < frames; i++) {
      for (var c2 = 0; c2 < nCh; c2++) {
        channels[c2][i] = v.getInt16(dataOff + (i * nCh + c2) * 2, true) / 32768;
      }
    }
    return { sampleRate: sr, channels: channels };
  }
  var api = { clamp: clamp, duration: duration, formatBytes: formatBytes, formatTime: formatTime,
    parseTime: parseTime, clone: clone, trim: trim, merge: merge, resample: resample, speed: speed,
    gain: gain, reverse: reverse, fade: fade, loop: loop, toMono: toMono,
    removeSilence: removeSilence, peaks: peaks, encodeWAV: encodeWAV, decodeWAV: decodeWAV };
  root.AudioCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
