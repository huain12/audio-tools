/* Audio Tools Hub editor. All processing local via Web Audio API. */
(function () {
  "use strict";
  var C = window.AudioCore;
  var tool = document.body.getAttribute("data-tool");
  if (!tool) return;
  var $ = function (id) { return document.getElementById(id); };
  var drop = $("drop"), fileInput = $("fileInput"), editor = $("editor"),
      statusEl = $("status"), resultEl = $("result"), canvas = $("wave"),
      playBtn = $("playBtn"), seek = $("seek"), vol = $("vol"),
      timeEl = $("timeLabel"), fileInfo = $("fileInfo"),
      processBtn = $("processBtn"), resetBtn = $("resetBtn"),
      previewBtn = $("previewBtn"), startIn = $("startTime"), endIn = $("endTime"),
      fileList = $("fileList");
  var ctx = null, files = [], audios = [], current = null, currentName = "",
      source = null, playing = false, playStartedAt = 0, playOffset = 0,
      raf = null, previewEnd = null, resultBlob = null, resultName = "",
      mediaRecorder = null, recChunks = [], recStream = null, recTimer = null, recStart = 0;
  var MAX_MB = 100;

  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function setStatus(msg, isErr) {
    statusEl.textContent = msg || "";
    statusEl.className = "status" + (isErr ? " error" : msg ? " ok" : "");
  }
  function bufferToAudio(buf) {
    var ch = [];
    for (var i = 0; i < buf.numberOfChannels; i++) ch.push(new Float32Array(buf.getChannelData(i)));
    return { channels: ch, sampleRate: buf.sampleRate };
  }
  function audioToBuffer(a) {
    var b = ac().createBuffer(a.channels.length, a.channels[0].length, a.sampleRate);
    for (var i = 0; i < a.channels.length; i++) b.copyToChannel(a.channels[i], i);
    return b;
  }
  function drawWave(a, selStart, selEnd) {
    if (!canvas) return;
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 800, h = 140;
    canvas.width = w * dpr; canvas.height = h * dpr;
    var g = canvas.getContext("2d"); g.scale(dpr, dpr);
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    g.fillStyle = dark ? "#17142b" : "#f3f0ff"; g.fillRect(0, 0, w, h);
    var pk = C.peaks(a, Math.floor(w / 3));
    var dur = C.duration(a);
    pk.forEach(function (p, i) {
      var x = i * 3, t = (i / pk.length) * dur;
      var inSel = selStart == null || (t >= selStart && t <= selEnd);
      g.fillStyle = inSel ? "#6d28d9" : (dark ? "#4c4470" : "#c4b5fd");
      var y1 = (1 - p[1]) * h / 2, y2 = (1 - p[0]) * h / 2;
      g.fillRect(x, y1, 2, Math.max(1, y2 - y1));
    });
    if (selStart != null && dur > 0) {
      g.fillStyle = "#2563eb";
      g.fillRect(selStart / dur * w - 1, 0, 2, h);
      g.fillRect(selEnd / dur * w - 1, 0, 2, h);
    }
    var pos = playing ? playOffset + (ac().currentTime - playStartedAt) : playOffset;
    if (dur > 0 && pos > 0) { g.fillStyle = "#dc2626"; g.fillRect(pos / dur * w - 1, 0, 2, h); }
  }
  function selRange() {
    if (!startIn || !endIn || !current) return [null, null];
    var s = C.parseTime(startIn.value), e = C.parseTime(endIn.value);
    if (isNaN(s)) s = 0;
    if (isNaN(e)) e = C.duration(current);
    return [s, e];
  }
  function refreshWave() { if (current) { var r = selRange(); drawWave(current, r[0], r[1]); } }
  function updateTime() {
    if (!current) return;
    var dur = C.duration(current);
    var pos = playing ? playOffset + (ac().currentTime - playStartedAt) : playOffset;
    if (pos > dur) pos = dur;
    timeEl.textContent = C.formatTime(pos) + " / " + C.formatTime(dur);
    if (document.activeElement !== seek) seek.value = dur ? Math.round(pos / dur * 1000) : 0;
    if (previewEnd != null && pos >= previewEnd) { stopPlay(); playOffset = selRange()[0] || 0; }
    refreshWave();
    if (playing) raf = requestAnimationFrame(updateTime);
  }
  function stopPlay() {
    if (source) { try { source.onended = null; source.stop(); } catch (e) {} source = null; }
    playing = false; previewEnd = null;
    if (raf) cancelAnimationFrame(raf);
    playBtn.textContent = "▶ Play";
  }
  function playFrom(offset, endAt) {
    if (!current) return;
    stopPlay();
    var a = ac();
    source = a.createBufferSource();
    source.buffer = audioToBuffer(current);
    var g = a.createGain(); g.gain.value = Number(vol.value);
    source.connect(g); g.connect(a.destination);
    playOffset = offset; playStartedAt = a.currentTime;
    previewEnd = endAt != null ? endAt : null;
    source.onended = function () { if (playing) { stopPlay(); playOffset = 0; updateTime(); } };
    source.start(0, offset);
    playing = true; playBtn.textContent = "⏸ Pause";
    updateTime();
  }
  playBtn.addEventListener("click", function () {
    if (!current) return;
    if (playing) {
      playOffset = playOffset + (ac().currentTime - playStartedAt);
      stopPlay(); updateTime();
    } else {
      if (playOffset >= C.duration(current) - 0.05) playOffset = 0;
      playFrom(playOffset, null);
    }
  });
  seek.addEventListener("input", function () {
    if (!current) return;
    var was = playing;
    playOffset = Number(seek.value) / 1000 * C.duration(current);
    if (was) playFrom(playOffset, null); else updateTime();
  });
  if (previewBtn) previewBtn.addEventListener("click", function () {
    var r = selRange();
    if (r[0] == null) return;
    playFrom(r[0], r[1]);
  });
  [startIn, endIn].forEach(function (el) {
    if (el) el.addEventListener("input", refreshWave);
  });
  if (canvas) {
    var dragging = null;
    function canvasTime(ev) {
      var rect = canvas.getBoundingClientRect();
      var x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
      return C.clamp(x / rect.width, 0, 1) * C.duration(current);
    }
    canvas.addEventListener("pointerdown", function (ev) {
      if (!current || !startIn) return;
      var t = canvasTime(ev), r = selRange();
      dragging = Math.abs(t - r[0]) < Math.abs(t - r[1]) ? "start" : "end";
      moveMarker(t);
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (dragging && current) moveMarker(canvasTime(ev));
    });
    window.addEventListener("pointerup", function () { dragging = null; });
    function moveMarker(t) {
      var r = selRange();
      if (dragging === "start") startIn.value = t.toFixed(2);
      else endIn.value = t.toFixed(2);
      if (C.parseTime(startIn.value) > C.parseTime(endIn.value)) {
        if (dragging === "start") endIn.value = startIn.value; else startIn.value = endIn.value;
      }
      refreshWave();
    }
  }

  function showAudio(a, name, sizeBytes) {
    current = a; currentName = name; playOffset = 0; stopPlay();
    editor.hidden = false; drop.hidden = true;
    fileInfo.textContent = name + " • " + C.formatBytes(sizeBytes) + " • " +
      C.formatTime(C.duration(a)) + " • " + a.channels.length + " channel" +
      (a.channels.length > 1 ? "s" : "") + " • " + a.sampleRate + " Hz";
    if (startIn) startIn.value = "0";
    if (endIn) endIn.value = C.duration(a).toFixed(2);
    resultEl.innerHTML = ""; resultBlob = null;
    updateTime(); refreshWave();
  }
  function decodeFile(file) {
    return file.arrayBuffer().then(function (buf) {
      return ac().decodeAudioData(buf);
    }).then(bufferToAudio);
  }
  function handleFiles(list) {
    var arr = Array.prototype.slice.call(list || []);
    if (!arr.length) return;
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].size > MAX_MB * 1024 * 1024) {
        setStatus(arr[i].name + " is larger than " + MAX_MB + " MB. Browsers can run out of memory decoding very large files — please use a smaller file.", true);
        return;
      }
    }
    setStatus("Decoding audio in your browser…");
    if (tool === "audio-merger") {
      files = files.concat(arr);
      Promise.all(arr.map(decodeFile)).then(function (decoded) {
        audios = audios.concat(decoded);
        renderFileList();
        editor.hidden = false; drop.hidden = true;
        showAudio(C.merge(audios), files.length + " files merged preview",
          files.reduce(function (t, f) { return t + f.size; }, 0));
        setStatus(files.length + " file(s) loaded. Reorder with ↑ ↓, then click Merge & Download.");
      }).catch(decodeError);
      return;
    }
    var file = arr[0];
    decodeFile(file).then(function (a) {
      files = [file]; audios = [a];
      showAudio(a, file.name, file.size);
      setStatus("Loaded. Nothing was uploaded — processing happens on your device.");
    }).catch(decodeError);
  }
  function decodeError(err) {
    var extra = tool === "audio-extractor"
      ? " This browser could not decode that video's audio track. Try an MP4 (AAC) or WebM file recorded in a browser, or convert the video first."
      : " The file may be corrupted, password-protected, or in a format this browser cannot decode (supported: MP3, WAV, OGG, M4A/AAC, FLAC in most browsers).";
    setStatus("Could not read that file." + extra, true);
  }
  function renderFileList() {
    if (!fileList) return;
    fileList.innerHTML = "";
    files.forEach(function (f, i) {
      var li = document.createElement("li");
      li.textContent = (i + 1) + ". " + f.name + " (" + C.formatBytes(f.size) + ", " +
        C.formatTime(C.duration(audios[i])) + ") ";
      [["↑", -1], ["↓", 1], ["✕", 0]].forEach(function (pair) {
        var b = document.createElement("button");
        b.type = "button"; b.className = "mini"; b.textContent = pair[0];
        b.setAttribute("aria-label", pair[0] === "✕" ? "Remove" : pair[0] === "↑" ? "Move up" : "Move down");
        b.addEventListener("click", function () {
          if (pair[1] === 0) { files.splice(i, 1); audios.splice(i, 1); }
          else {
            var j = i + pair[1];
            if (j < 0 || j >= files.length) return;
            var tf = files[i]; files[i] = files[j]; files[j] = tf;
            var ta = audios[i]; audios[i] = audios[j]; audios[j] = ta;
          }
          renderFileList();
          if (audios.length) showAudio(C.merge(audios), files.length + " files merged preview",
            files.reduce(function (t, f) { return t + f.size; }, 0));
        });
        li.appendChild(b);
      });
      fileList.appendChild(li);
    });
  }
  drop.addEventListener("click", function (e) { if (e.target.tagName !== "INPUT") fileInput.click(); });
  fileInput.addEventListener("change", function () { handleFiles(fileInput.files); fileInput.value = ""; });
  ["dragover", "dragenter"].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); });
  });
  ["dragleave", "drop"].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); });
  });
  drop.addEventListener("drop", function (e) { handleFiles(e.dataTransfer.files); });

  function baseName() {
    return (currentName || "audio").replace(/\.[^.]+$/, "").replace(/[^\w\- ]+/g, "").trim() || "audio";
  }
  function loadLame() {
    if (window.lamejs) return Promise.resolve();
    setStatus("Loading MP3 encoder (lamejs)…");
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js";
      s.onload = resolve;
      s.onerror = function () { reject(new Error("MP3 encoder could not load (network). Check your connection, or download WAV instead.")); };
      document.head.appendChild(s);
    });
  }
  function encodeMP3(a, kbps) {
    return loadLame().then(function () {
      var nCh = Math.min(2, a.channels.length);
      var enc = new window.lamejs.Mp3Encoder(nCh, a.sampleRate, kbps);
      var parts = [], block = 1152, len = a.channels[0].length;
      function to16(ch, from, to) {
        var out = new Int16Array(to - from);
        for (var i = from; i < to; i++) {
          var s = C.clamp(ch[i], -1, 1);
          out[i - from] = s < 0 ? s * 32768 : s * 32767;
        }
        return out;
      }
      for (var i = 0; i < len; i += block) {
        var end = Math.min(len, i + block);
        var data = nCh === 2
          ? enc.encodeBuffer(to16(a.channels[0], i, end), to16(a.channels[1], i, end))
          : enc.encodeBuffer(to16(a.channels[0], i, end));
        if (data.length) parts.push(new Uint8Array(data));
      }
      var tail = enc.flush();
      if (tail.length) parts.push(new Uint8Array(tail));
      return new Blob(parts, { type: "audio/mpeg" });
    });
  }
  function showResult(blob, name, note) {
    resultBlob = blob; resultName = name;
    var url = URL.createObjectURL(blob);
    resultEl.innerHTML = "";
    var p = document.createElement("p");
    p.innerHTML = "<strong>Done.</strong> " + note + " Output: " + name + " (" + C.formatBytes(blob.size) + ")";
    var audio = document.createElement("audio");
    audio.controls = true; audio.src = url; audio.style.width = "100%";
    var a = document.createElement("a");
    a.href = url; a.download = name; a.className = "btn primary big";
    a.textContent = "⬇ Download " + name;
    resultEl.appendChild(p); resultEl.appendChild(audio); resultEl.appendChild(a);
    setStatus("Processing complete. Preview above, then download.");
  }
  function exportAudio(a, suffix, note) {
    var fmtEl = $("outFormat");
    var fmt = fmtEl ? fmtEl.value : (tool === "wav-to-mp3" || tool === "mp3-cutter" ? "mp3" : "wav");
    if (fmt === "mp3") {
      var kbpsEl = $("bitrate");
      return encodeMP3(a, kbpsEl ? Number(kbpsEl.value) : 192).then(function (blob) {
        showResult(blob, baseName() + suffix + ".mp3", note);
      });
    }
    showResult(new Blob([C.encodeWAV(a)], { type: "audio/wav" }), baseName() + suffix + ".wav", note);
    return Promise.resolve();
  }
  function num(id, fallback) {
    var el = $(id);
    var v = el ? Number(el.value) : NaN;
    return isNaN(v) ? fallback : v;
  }
  processBtn.addEventListener("click", function () {
    if (!current && tool !== "audio-recorder") { setStatus("Choose an audio file first.", true); return; }
    processBtn.disabled = true;
    setStatus("Processing on your device…");
    setTimeout(function () {
      try {
        var out, note = "";
        switch (tool) {
          case "mp3-cutter":
          case "audio-trimmer": {
            var r = selRange();
            out = C.trim(current, r[0], r[1]);
            note = "Kept " + C.formatTime(r[0]) + " – " + C.formatTime(r[1]) + " (" + C.formatTime(C.duration(out)) + ").";
            break;
          }
          case "audio-merger":
            out = C.merge(audios);
            note = files.length + " files joined, total " + C.formatTime(C.duration(out)) + ".";
            break;
          case "volume-booster": {
            var pct = num("gainPct", 150);
            var res = C.gain(current, pct / 100, $("normalize") && $("normalize").checked);
            out = res.audio;
            note = "Volume ×" + res.appliedGain.toFixed(2) + "." +
              (res.clippedSamples ? " " + res.clippedSamples.toLocaleString() + " samples clipped — enable Normalize or lower the boost to avoid distortion." : " No clipping.");
            break;
          }
          case "speed-changer": {
            var f = num("speedFactor", 1.25);
            out = C.speed(current, f);
            note = "Speed ×" + f + " by resampling (pitch changes with speed), new length " + C.formatTime(C.duration(out)) + ".";
            break;
          }
          case "audio-reverser": out = C.reverse(current); note = "Audio reversed."; break;
          case "fade-in-out":
            out = C.fade(current, num("fadeIn", 2), num("fadeOut", 2));
            note = "Fade in " + num("fadeIn", 2) + "s, fade out " + num("fadeOut", 2) + "s.";
            break;
          case "loop-generator": {
            var times = Math.min(100, Math.max(1, Math.round(num("loopTimes", 3))));
            out = C.loop(current, times);
            note = "Looped " + times + "×, total " + C.formatTime(C.duration(out)) + ".";
            break;
          }
          case "stereo-to-mono": out = C.toMono(current); note = "Converted to mono (channels averaged)."; break;
          case "silence-remover": {
            var sr2 = C.removeSilence(current, num("threshold", -40), num("minSilence", 0.5), 0.05);
            out = sr2.audio;
            note = "Removed " + sr2.removedSec.toFixed(1) + "s of silence. New length " + C.formatTime(C.duration(out)) + ".";
            break;
          }
          case "waveform-viewer":
            out = current; note = "Waveform above is drawn from your real audio samples.";
            break;
          case "wav-to-mp3": out = current; note = "Converted to MP3."; break;
          case "mp3-to-wav": out = current; note = "Converted to WAV (uncompressed PCM)."; break;
          case "audio-extractor": out = current; note = "Audio track extracted from your video."; break;
          case "audio-recorder":
            if (!current) throw new Error("Record something first, then process.");
            out = current; note = "Your recording.";
            break;
          default: out = current;
        }
        var suffix = { "mp3-cutter": "-cut", "audio-trimmer": "-trimmed", "audio-merger": "-merged",
          "volume-booster": "-louder", "speed-changer": "-speed", "audio-reverser": "-reversed",
          "fade-in-out": "-fade", "loop-generator": "-loop", "stereo-to-mono": "-mono",
          "silence-remover": "-nosilence", "audio-extractor": "-audio" }[tool] || "-edited";
        exportAudio(out, suffix, note).catch(function (e) { setStatus(e.message, true); })
          .then(function () { processBtn.disabled = false; });
      } catch (e) {
        setStatus(e.message, true);
        processBtn.disabled = false;
      }
    }, 30);
  });
  resetBtn.addEventListener("click", function () {
    stopPlay(); files = []; audios = []; current = null; playOffset = 0;
    editor.hidden = true; drop.hidden = false; resultEl.innerHTML = "";
    if (fileList) fileList.innerHTML = "";
    setStatus("");
  });

  /* Recorder */
  var recBtn = $("recBtn"), recStop = $("recStop"), recLabel = $("recLabel");
  if (recBtn) {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      recLabel.textContent = "Recording is not supported in this browser. Use a recent Chrome, Edge, Firefox or Safari over HTTPS.";
      recBtn.disabled = true;
    }
    recBtn.addEventListener("click", function () {
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        recStream = stream; recChunks = [];
        mediaRecorder = new MediaRecorder(stream);
        mediaRecorder.ondataavailable = function (e) { if (e.data.size) recChunks.push(e.data); };
        mediaRecorder.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          clearInterval(recTimer);
          var blob = new Blob(recChunks, { type: mediaRecorder.mimeType || "audio/webm" });
          var file = new File([blob], "recording.webm", { type: blob.type });
          decodeFile(file).then(function (a) {
            files = [file]; audios = [a];
            showAudio(a, "recording", blob.size);
            setStatus("Recording ready. Play it back, then download as WAV or MP3.");
          }).catch(decodeError);
          recBtn.disabled = false; recStop.disabled = true;
          recLabel.textContent = "";
        };
        mediaRecorder.start();
        recStart = Date.now();
        recBtn.disabled = true; recStop.disabled = false;
        recTimer = setInterval(function () {
          recLabel.textContent = "● Recording… " + C.formatTime((Date.now() - recStart) / 1000);
        }, 200);
      }).catch(function () {
        setStatus("Microphone permission was denied or no microphone was found. Allow microphone access in your browser's site settings, connect a mic, then try again. Nothing is recorded or uploaded without your permission.", true);
      });
    });
    recStop.addEventListener("click", function () {
      if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
    });
  }
  window.addEventListener("resize", refreshWave);
})();
