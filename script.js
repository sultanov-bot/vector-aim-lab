(() => {
  const defaults = { smartAim: true, headTracking: true, aimLock: true, smoothness: 65, fov: 120, sensitivity: 12 };
  const controls = Object.fromEntries(Object.keys(defaults).map(key => [key, document.getElementById(key)]));
  const canvas = document.getElementById('aimCanvas');
  const ctx = canvas.getContext('2d');
  const arena = document.getElementById('arena');
  const pauseButton = document.getElementById('pauseButton');
  const targets = [
    { x: .30, y: .43, phase: .4, speed: .47, size: 1 },
    { x: .70, y: .44, phase: 2.5, speed: .36, size: .82 },
    { x: .52, y: .66, phase: 4.2, speed: .31, size: .68 }
  ];
  let state = { ...defaults };
  let aim = { x: .5, y: .5 };
  let lockedTarget = null;
  let elapsed = 0;
  let lastTime = 0;
  let paused = false;
  let width = 0;
  let height = 0;

  try {
    const saved = JSON.parse(localStorage.getItem('vector-aim-settings') || '{}');
    for (const [key, value] of Object.entries(defaults)) {
      if (typeof value === 'boolean' && typeof saved[key] === 'boolean') state[key] = saved[key];
      if (typeof value === 'number' && typeof saved[key] === 'number' && Number.isFinite(saved[key])) {
        state[key] = Math.min(Number(controls[key].max), Math.max(Number(controls[key].min), saved[key]));
      }
    }
  } catch (error) {
    console.warn('Не удалось загрузить сохранённые настройки:', error);
  }

  function updateUI(save = true) {
    for (const [key, control] of Object.entries(controls)) {
      if (control.type === 'checkbox') control.checked = state[key];
      else {
        control.value = state[key];
        control.style.setProperty('--progress', `${(state[key] - control.min) / (control.max - control.min) * 100}%`);
      }
    }
    document.getElementById('smoothValue').textContent = `${state.smoothness}%`;
    document.getElementById('fovValue').textContent = `${state.fov}°`;
    document.getElementById('fovReadout').textContent = `${state.fov}°`;
    document.getElementById('sensitivityValue').textContent = `${(state.sensitivity / 10).toFixed(1)}×`;
    document.getElementById('modeReadout').textContent = state.smartAim ? 'SMART AIM' : 'РУЧНОЙ';
    for (const [id, enabled] of [['smartStatus', state.smartAim], ['headStatus', state.headTracking], ['lockStatus', state.aimLock]]) {
      const element = document.getElementById(id);
      element.classList.toggle('off', !enabled);
      element.innerHTML = `<span></span> ${enabled ? 'АКТИВНО' : 'ВЫКЛЮЧЕНО'}`;
    }
    if (!state.aimLock || !state.smartAim) lockedTarget = null;
    if (save) {
      try {
        localStorage.setItem('vector-aim-settings', JSON.stringify(state));
        document.querySelector('.settings-footer span:first-child').innerHTML = '<span class="status-dot"></span> ИЗМЕНЕНИЯ СОХРАНЕНЫ';
      } catch (error) {
        console.warn('Не удалось сохранить настройки:', error);
        document.querySelector('.settings-footer span:first-child').textContent = 'НЕ УДАЛОСЬ СОХРАНИТЬ';
      }
    }
  }

  for (const [key, control] of Object.entries(controls)) {
    control.addEventListener('input', () => {
      state[key] = control.type === 'checkbox' ? control.checked : Number(control.value);
      updateUI();
      if (paused) draw();
    });
  }
  document.getElementById('resetButton').addEventListener('click', () => {
    state = { ...defaults };
    lockedTarget = null;
    updateUI();
    if (paused) draw();
  });
  pauseButton.addEventListener('click', () => {
    paused = !paused;
    pauseButton.innerHTML = paused ? '<span class="pause-icon">▶</span> Продолжить' : '<span class="pause-icon">Ⅱ</span> Пауза';
    document.querySelector('.arena-live').innerHTML = paused ? '<span></span> СИМУЛЯЦИЯ НА ПАУЗЕ' : '<span></span> СИМУЛЯЦИЯ АКТИВНА';
    lastTime = 0;
    if (!paused) requestAnimationFrame(frame);
  });
  const helpDialog = document.getElementById('helpDialog');
  for (const id of ['helpButton', 'mobileHelpButton']) {
    document.getElementById(id).addEventListener('click', () => helpDialog.showModal());
  }
  const closeArenaButton = document.getElementById('closeArenaButton');
  function setExpanded(expanded) {
    arena.classList.toggle('expanded', expanded);
    document.body.classList.toggle('arena-expanded', expanded);
    closeArenaButton.hidden = !expanded;
  }
  async function closeArena() {
    if (document.fullscreenElement === arena) await document.exitFullscreen();
    else setExpanded(false);
  }
  setExpanded(false);
  document.getElementById('expandButton').addEventListener('click', async () => {
    try {
      if (arena.requestFullscreen && document.fullscreenEnabled) await arena.requestFullscreen();
      else setExpanded(true);
    } catch (error) {
      console.warn('Полноэкранный режим недоступен:', error);
      setExpanded(true);
    }
  });
  closeArenaButton.addEventListener('click', () => {
    closeArena().catch(error => console.error('Не удалось свернуть симуляцию:', error));
  });
  document.addEventListener('fullscreenchange', () => setExpanded(document.fullscreenElement === arena));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && arena.classList.contains('expanded') && !document.fullscreenElement) setExpanded(false);
  });
  document.querySelectorAll('.nav-link').forEach(link => link.addEventListener('click', () => {
    document.querySelectorAll('.nav-link').forEach(item => item.classList.remove('active'));
    link.classList.add('active');
  }));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  }
  function line(x1, y1, x2, y2) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  function circle(x, y, radius) {
    ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.stroke();
  }
  function targetPosition(target) {
    return {
      x: (target.x + Math.sin(elapsed * target.speed + target.phase) * .075) * width,
      y: (target.y + Math.cos(elapsed * target.speed * .8 + target.phase) * .045) * height
    };
  }
  function drawTarget(target, position, selected) {
    const { x, y } = position;
    const s = target.size;
    const headY = y - 15 * s;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#101a13';
    ctx.strokeStyle = selected ? '#d7fb71' : '#829b79';
    ctx.lineWidth = selected ? 1.4 : 1;
    ctx.beginPath(); ctx.arc(0, -15, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-8, -5); ctx.lineTo(-14, 2); ctx.lineTo(-11, 19); ctx.lineTo(11, 19); ctx.lineTo(14, 2); ctx.lineTo(8, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = selected ? '#d7fb71' : '#829b79a0';
    line(-20, -27, -14, -27); line(-20, -27, -20, -21);
    line(20, -27, 14, -27); line(20, -27, 20, -21);
    line(-20, 25, -14, 25); line(-20, 25, -20, 19);
    line(20, 25, 14, 25); line(20, 25, 20, 19);
    ctx.restore();
    if (selected) {
      ctx.fillStyle = '#d7fb71';
      ctx.font = '700 8px Manrope, sans-serif';
      ctx.fillText('ЦЕЛЬ ЗАХВАЧЕНА', x + 24 * s, headY - 5);
      ctx.strokeStyle = '#d7fb7180';
      line(x + 15 * s, headY, x + 21 * s, headY);
    }
  }
  function draw() {
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#344230'); gradient.addColorStop(.55, '#263326'); gradient.addColorStop(1, '#1b251d');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
    const cx = width / 2, cy = height / 2;
    ctx.strokeStyle = '#c7e4b10b'; ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 32) line(x, 0, x, height);
    for (let y = 0; y < height; y += 32) line(0, y, width, y);
    ctx.strokeStyle = '#c7e4b115'; line(cx, 0, cx, height); line(0, cy, width, cy);
    const radius = Math.min(width, height) * (.17 + state.fov / 180 * .26);
    ctx.strokeStyle = '#d1f6b526'; ctx.setLineDash([3, 5]); circle(cx, cy, radius); ctx.setLineDash([]);
    ctx.strokeStyle = '#d1f6b50f'; circle(cx, cy, radius * .7);

    const positions = targets.map(targetPosition);
    const eligible = positions.map((point, index) => ({ index, distance: Math.hypot(point.x - cx, point.y - cy) })).filter(item => item.distance <= radius).sort((a, b) => a.distance - b.distance);
    if (state.smartAim) {
      if (!state.aimLock || !eligible.some(item => item.index === lockedTarget)) lockedTarget = eligible.length ? eligible[0].index : null;
    } else lockedTarget = null;
    const selected = lockedTarget;
    document.getElementById('targetReadout').textContent = selected === null ? 'ПОИСК' : `ЦЕЛЬ 0${selected + 1}`;
    positions.forEach((point, index) => drawTarget(targets[index], point, index === selected));
    const ax = aim.x * width, ay = aim.y * height;
    ctx.strokeStyle = '#e5ffbd'; ctx.lineWidth = 1.3;
    line(ax - 12, ay, ax - 5, ay); line(ax + 5, ay, ax + 12, ay);
    line(ax, ay - 12, ax, ay - 5); line(ax, ay + 5, ax, ay + 12);
    ctx.fillStyle = '#e5ffbd'; ctx.beginPath(); ctx.arc(ax, ay, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#d7fb7150'; circle(ax, ay, 18);
  }
  function frame(time) {
    if (paused) return;
    const dt = lastTime ? Math.min((time - lastTime) / 1000, .05) : 0;
    lastTime = time;
    elapsed += dt;
    if (lockedTarget !== null && state.smartAim) {
      const point = targetPosition(targets[lockedTarget]);
      const target = targets[lockedTarget];
      const destination = { x: point.x / width, y: (point.y - (state.headTracking ? 15 * target.size : 0)) / height };
      const speed = (.8 + (100 - state.smoothness) / 100 * 9) * (state.sensitivity / 10);
      const step = 1 - Math.exp(-speed * dt);
      aim.x += (destination.x - aim.x) * step;
      aim.y += (destination.y - aim.y) * step;
    }
    draw();
    requestAnimationFrame(frame);
  }
  updateUI(false);
  new ResizeObserver(resize).observe(canvas);
  requestAnimationFrame(frame);
})();
