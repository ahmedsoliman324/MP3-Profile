
  const themeToggle = document.getElementById('themeToggle');
  const htmlEl = document.documentElement;

  themeToggle.addEventListener('click', () => {
    const isLight = htmlEl.getAttribute('data-theme') === 'light';
    htmlEl.setAttribute('data-theme', isLight ? 'dark' : 'light');
    themeToggle.innerHTML = isLight ? '&#9789;' : '&#9728;';
  });

  const DB_NAME = 'deckPlayerDB';
  const STORE_NAME = 'tracks';
  let db = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
          store.createIndex('order', 'order', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function dbGetAll() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result.sort((a, b) => a.order - b.order));
      req.onerror = () => reject(req.error);
    });
  }

  function dbAdd(name, blob, order) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.add({ name, blob, order });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function dbDelete(id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function dbUpdateOrder(id, order) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const record = getReq.result;
        record.order = order;
        store.put(record);
        resolve();
      };
      getReq.onerror = () => reject(getReq.error);
    });
  }

  async function persistReorder() {
    for (let i = 0; i < playlist.length; i++) {
      await dbUpdateOrder(playlist[i].id, i);
    }
  }

  async function restorePlaylist() {
    const records = await dbGetAll();
    if (records.length === 0) return;
    playlist = records.map(r => ({
      id: r.id,
      name: r.name,
      url: URL.createObjectURL(r.blob)
    }));
    renderPlaylist();
    trackSub.textContent = `${playlist.length} track${playlist.length === 1 ? '' : 's'} restored`;
  }

  const audio = document.getElementById('audio');
  const fileInput = document.getElementById('fileInput');
  const dropZone = document.getElementById('dropZone');
  const playlistEl = document.getElementById('playlist');
  const trackName = document.getElementById('trackName');
  const trackSub = document.getElementById('trackSub');
  const playBtn = document.getElementById('playBtn');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const shuffleBtn = document.getElementById('shuffleBtn');
  const repeatBtn = document.getElementById('repeatBtn');
  const progressTrack = document.getElementById('progressTrack');
  const progressFill = document.getElementById('progressFill');
  const timeCurrent = document.getElementById('timeCurrent');
  const timeTotal = document.getElementById('timeTotal');
  const volumeSlider = document.getElementById('volumeSlider');
  const reelLeft = document.getElementById('reelLeft');
  const reelRight = document.getElementById('reelRight');
  const visualizer = document.getElementById('visualizer');

  let playlist = [];
  let currentIndex = -1;
  let isShuffle = false;
  let shuffleOrder = [];
  let shufflePos = 0;
  let repeatMode = 'off';
  let dragSrcIndex = null;

  audio.volume = 0.8;

  const BAR_COUNT = 28;
  for (let i = 0; i < BAR_COUNT; i++) {
    const bar = document.createElement('div');
    bar.className = 'bar';
    visualizer.appendChild(bar);
  }
  const bars = Array.from(visualizer.querySelectorAll('.bar'));

  let audioCtx = null;
  let analyser = null;
  let sourceNode = null;
  let freqData = null;
  let rafId = null;

  function setupAudioGraph() {
    if (audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      freqData = new Uint8Array(analyser.frequencyBinCount);
      sourceNode = audioCtx.createMediaElementSource(audio);
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch (err) {
      console.log('Visualizer unavailable:', err);
    }
  }

  function drawVisualizer() {
    rafId = requestAnimationFrame(drawVisualizer);
    if (!analyser) return;
    analyser.getByteFrequencyData(freqData);
    for (let i = 0; i < BAR_COUNT; i++) {
      const v = freqData[i] || 0;
      const h = Math.max(3, (v / 255) * 44);
      bars[i].style.height = h + 'px';
    }
  }

  function stopVisualizer() {
    bars.forEach(b => b.style.height = '3px');
  }

  function formatTime(seconds) {
    if (isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  }

  function cleanName(filename) {
    return filename.replace(/\.mp3$/i, '');
  }

  function renderPlaylist() {
    if (playlist.length === 0) {
      playlistEl.innerHTML = '<div class="empty-msg">Your playlist is empty</div>';
      return;
    }
    playlistEl.innerHTML = '';
    playlist.forEach((track, i) => {
      const row = document.createElement('div');
      row.className = 'track' + (i === currentIndex ? ' active' : '');
      row.draggable = true;
      row.dataset.index = i;

      const num = document.createElement('span');
      num.className = 'track-num';
      num.textContent = (i + 1).toString().padStart(2, '0');

      const title = document.createElement('span');
      title.className = 'track-title';
      title.textContent = cleanName(track.name);
      title.addEventListener('click', () => loadTrack(i, true));

      const del = document.createElement('button');
      del.className = 'track-delete';
      del.innerHTML = '&#10005;';
      del.title = 'Remove';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        removeTrack(i);
      });

      row.appendChild(num);
      row.appendChild(title);
      row.appendChild(del);

      row.addEventListener('dragstart', () => {
        dragSrcIndex = i;
        row.classList.add('dragging');
      });
      row.addEventListener('dragend', () => {
        row.classList.remove('dragging');
      });
      row.addEventListener('dragover', (e) => e.preventDefault());
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragSrcIndex === null || dragSrcIndex === i) return;
        reorderTrack(dragSrcIndex, i);
      });

      playlistEl.appendChild(row);
    });
  }

  function reorderTrack(from, to) {
    const wasPlaying = playlist[currentIndex];
    const [moved] = playlist.splice(from, 1);
    playlist.splice(to, 0, moved);
    if (wasPlaying) currentIndex = playlist.indexOf(wasPlaying);
    if (isShuffle) buildShuffleOrder();
    persistReorder();
    renderPlaylist();
  }

  function removeTrack(i) {
    const wasCurrent = i === currentIndex;
    const removed = playlist[i];
    dbDelete(removed.id);
    playlist.splice(i, 1);
    if (playlist.length === 0) {
      currentIndex = -1;
      audio.pause();
      audio.removeAttribute('src');
      trackName.textContent = 'No track loaded';
      trackSub.textContent = 'Load MP3 files to begin';
    } else if (wasCurrent) {
      loadTrack(Math.min(i, playlist.length - 1), true);
    } else if (i < currentIndex) {
      currentIndex--;
    }
    if (isShuffle) buildShuffleOrder();
    persistReorder();
    renderPlaylist();
  }

  function buildShuffleOrder() {
    shuffleOrder = playlist.map((_, i) => i);
    for (let i = shuffleOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffleOrder[i], shuffleOrder[j]] = [shuffleOrder[j], shuffleOrder[i]];
    }
    shufflePos = shuffleOrder.indexOf(currentIndex);
    if (shufflePos === -1) shufflePos = 0;
  }

  function loadTrack(index, autoplay) {
    if (index < 0 || index >= playlist.length) return;
    setupAudioGraph();
    currentIndex = index;
    const track = playlist[index];
    audio.src = track.url;
    trackName.textContent = cleanName(track.name);
    trackSub.textContent = `Track ${index + 1} of ${playlist.length}`;
    renderPlaylist();
    if (autoplay) {
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      audio.play().catch(err => {
        trackSub.textContent = 'Tap play to start';
        console.log('Autoplay blocked:', err);
      });
    }
  }

  function playPause() {
    if (playlist.length === 0) return;
    if (currentIndex === -1) {
      loadTrack(0, true);
      return;
    }
    setupAudioGraph();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    if (audio.paused) {
      audio.play().catch(err => {
        trackSub.textContent = 'Playback error, try again';
        console.log('Play failed:', err);
      });
    } else {
      audio.pause();
    }
  }

  function nextTrack(auto) {
    if (playlist.length === 0) return;
    if (auto && repeatMode === 'one') {
      loadTrack(currentIndex, true);
      return;
    }
    if (isShuffle) {
      if (shuffleOrder.length === 0) buildShuffleOrder();
      if (auto && shufflePos >= shuffleOrder.length - 1 && repeatMode === 'off') return;
      shufflePos = (shufflePos + 1) % shuffleOrder.length;
      loadTrack(shuffleOrder[shufflePos], true);
    } else {
      if (auto && currentIndex >= playlist.length - 1 && repeatMode === 'off') return;
      const next = (currentIndex + 1) % playlist.length;
      loadTrack(next, true);
    }
  }

  function prevTrack() {
    if (playlist.length === 0) return;
    if (isShuffle) {
      if (shuffleOrder.length === 0) buildShuffleOrder();
      shufflePos = (shufflePos - 1 + shuffleOrder.length) % shuffleOrder.length;
      loadTrack(shuffleOrder[shufflePos], true);
    } else {
      const prev = (currentIndex - 1 + playlist.length) % playlist.length;
      loadTrack(prev, true);
    }
  }

  async function addFiles(fileList) {
    const files = Array.from(fileList).filter(f =>
      f.type === 'audio/mpeg' || f.name.toLowerCase().endsWith('.mp3')
    );
    for (const file of files) {
      const order = playlist.length;
      const id = await dbAdd(file.name, file, order);
      playlist.push({ id, name: file.name, url: URL.createObjectURL(file) });
    }
    renderPlaylist();
    if (currentIndex === -1 && playlist.length > 0) {
      loadTrack(0, true);
    }
    if (isShuffle) buildShuffleOrder();
  }

  fileInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    fileInput.value = '';
  });

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
  });
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });

  playBtn.addEventListener('click', playPause);
  nextBtn.addEventListener('click', () => nextTrack(false));
  prevBtn.addEventListener('click', prevTrack);

  shuffleBtn.addEventListener('click', () => {
    isShuffle = !isShuffle;
    shuffleBtn.classList.toggle('toggle-on', isShuffle);
    if (isShuffle) buildShuffleOrder();
  });

  repeatBtn.addEventListener('click', () => {
    if (repeatMode === 'off') repeatMode = 'all';
    else if (repeatMode === 'all') repeatMode = 'one';
    else repeatMode = 'off';
    repeatBtn.textContent = 'REPEAT: ' + repeatMode.toUpperCase();
    repeatBtn.classList.toggle('toggle-on', repeatMode !== 'off');
  });

  volumeSlider.addEventListener('input', (e) => {
    audio.volume = parseFloat(e.target.value);
  });

  progressTrack.addEventListener('click', (e) => {
    if (!audio.duration) return;
    const rect = progressTrack.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    audio.currentTime = ratio * audio.duration;
  });

  const clearBtn = document.getElementById('clearBtn');
  clearBtn.addEventListener('click', async () => {
    if (playlist.length === 0) return;
    if (!confirm('Remove all tracks from the saved playlist?')) return;
    audio.pause();
    audio.removeAttribute('src');
    for (const track of playlist) {
      await dbDelete(track.id);
    }
    playlist = [];
    currentIndex = -1;
    trackName.textContent = 'No track loaded';
    trackSub.textContent = 'Load MP3 files to begin';
    renderPlaylist();
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') {
      e.preventDefault();
      playPause();
    } else if (e.code === 'ArrowRight') {
      nextTrack(false);
    } else if (e.code === 'ArrowLeft') {
      prevTrack();
    }
  });

  audio.addEventListener('play', () => {
    playBtn.innerHTML = '&#10074;&#10074;';
    reelLeft.classList.add('spin');
    reelRight.classList.add('spin');
    if (!rafId) drawVisualizer();
  });

  audio.addEventListener('pause', () => {
    playBtn.innerHTML = '&#9654;';
    reelLeft.classList.remove('spin');
    reelRight.classList.remove('spin');
    stopVisualizer();
  });

  audio.addEventListener('timeupdate', () => {
    if (audio.duration) {
      const pct = (audio.currentTime / audio.duration) * 100;
      progressFill.style.width = pct + '%';
      timeCurrent.textContent = formatTime(audio.currentTime);
      timeTotal.textContent = formatTime(audio.duration);
    }
  });

  audio.addEventListener('ended', () => {
    nextTrack(true);
  });

  openDB().then(database => {
    db = database;
    restorePlaylist();
  }).catch(err => {
    console.log('IndexedDB unavailable:', err);
    trackSub.textContent = 'Saving is unavailable in this browser';
  });

