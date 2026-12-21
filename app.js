const $ = id => document.getElementById(id);
const tones = ['#e5c15e', '#91bb88', '#83b2d2', '#db8b87', '#b29bd5', '#eeede5'];
const colorNames = ['黄', '緑', '青', '赤', '紫', '白'];
const paletteOrder = [3, 0, 1, 2, 4, 5];
const key = 'tabletop-dial-v1';
let players = tones.map((_, index) => ({ name: 'プレイヤー ' + (index + 1), score: 0, color: index }));
let lastChange = null;
let rounds = [];
let presets = [];
let editing = false;
const scoreSteps = [1, 10, 100];
const methods = { rotate: 'クルクル', tap: 'タップ' };
let scoreMethod = 'rotate';
let scoreStep = 1;
let countdownEnabled = false;
const timerCueOptions = [
  { id: '1-5', label: '1～5', clips: { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5' } },
  { id: '5', label: '5秒前', clips: { 5: 'before-5' } },
  { id: '6-10', label: '6～10', clips: { 6: '6', 7: '7', 8: '8', 9: '9', 10: 'number-10' } },
  { id: '10', label: '10秒前', clips: { 10: '10' } },
  { id: '20', label: '20秒前', clips: { 20: '20' } },
  { id: '30', label: '30秒前', clips: { 30: '30' } },
  { id: '60', label: '1分前', clips: { 60: '60' } },
  { id: '180', label: '3分前', clips: { 180: '180' } },
  { id: '300', label: '5分前', clips: { 300: '300' } },
  { id: '600', label: '10分前', clips: { 600: '600' } }
];
const defaultTimerCueIds = ['1-5', '10', '60'];
let enabledTimerCueIds = [...defaultTimerCueIds];
const diceSides = [2, 4, 6, 8, 10, 12];
let diceCounts = [0, 0, 1, 0, 0, 0];
let selected = -1;
let gesture = null;
let draw = null;
let dragging = null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const scoreAnimations = new WeakMap();

try {
  const data = JSON.parse(localStorage.getItem(key));
  if (data?.players?.length === 6) ({ players, lastChange } = data);
  if (Array.isArray(data?.rounds)) rounds = data.rounds;
  if (Array.isArray(data?.presets)) presets = data.presets;
  if (scoreSteps.includes(data?.tapPoints)) {
    scoreMethod = 'tap';
    scoreStep = data.tapPoints;
  }
  if (data?.scoreMethod === 'rotate' || data?.scoreMethod === 'tap') scoreMethod = data.scoreMethod;
  if (scoreSteps.includes(data?.scoreStep)) scoreStep = data.scoreStep;
  countdownEnabled = data?.countdownEnabled === true;
  if (Array.isArray(data?.enabledTimerCueIds)) {
    enabledTimerCueIds = timerCueOptions.filter(option => data.enabledTimerCueIds.includes(option.id))
      .map(option => option.id);
  }
  if (Array.isArray(data?.diceCounts) && data.diceCounts.length === diceSides.length &&
      data.diceCounts.every(count => Number.isInteger(count) && count >= 0 && count <= 6)) {
    diceCounts = data.diceCounts;
  }
} catch {}

function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ players, lastChange, rounds, presets, scoreMethod, scoreStep, diceCounts, countdownEnabled, enabledTimerCueIds }));
  } catch {}
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showScore(score, value) {
  const text = String(value);
  if (score.textContent === text) return;
  score.textContent = text;
  score.style.setProperty('--score-scale', Math.min(1, 3 / text.length));
}

function pastPoints(playerId) {
  return rounds.reduce((sum, round) => sum + (round.find(entry => entry.id === playerId)?.score ?? 0), 0);
}

function changeScore(index, amount, score, animate = false) {
  if (!amount) return;
  const previous = players[index].score;
  const total = previous + amount;
  lastChange = { type: 'score', index, score: previous };
  players[index].score = total;
  save();
  $('undo').disabled = false;

  const animation = scoreAnimations.get(score);
  if (animation !== undefined) cancelAnimationFrame(animation);
  const totalLabel = score.parentElement.querySelector('.round-total');
  const past = totalLabel ? pastPoints(players[index].id) : 0;
  function update(value) {
    showScore(score, value);
    if (totalLabel) totalLabel.textContent = String(past + value);
  }
  update(previous);
  if (!animate || reducedMotion.matches) {
    delete score.dataset.change;
    update(total);
    scoreAnimations.delete(score);
    return;
  }

  score.dataset.change = amount > 0 ? 'gain' : 'loss';
  const duration = Math.min(1000, Math.abs(amount) * 100);
  const started = performance.now();
  function tick(now) {
    if (!score.isConnected) return;
    const progress = Math.max(0, Math.min(1, (now - started) / duration));
    const value = previous + Math.sign(amount) * Math.floor(Math.abs(amount) * progress);
    update(value);
    if (progress < 1) scoreAnimations.set(score, requestAnimationFrame(tick));
    else {
      delete score.dataset.change;
      scoreAnimations.delete(score);
    }
  }
  scoreAnimations.set(score, requestAnimationFrame(tick));
}

let clickAudio;
let clickBuffer;
const AudioContextClass = window.AudioContext || window.webkitAudioContext;

function enableClickAudio() {
  if (!AudioContextClass) return;
  if (!clickAudio) {
    try {
      clickAudio = new AudioContextClass({ latencyHint: 'interactive' });
      const sampleRate = clickAudio.sampleRate;
      clickBuffer = clickAudio.createBuffer(1, Math.ceil(sampleRate * .012), sampleRate);
      const samples = clickBuffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const time = i / sampleRate;
        samples[i] = .18 * Math.sin(2 * Math.PI * 1550 * time) * Math.exp(-410 * time);
      }
    } catch {
      return;
    }
  }
  if (clickAudio.state !== 'running') clickAudio.resume().catch(() => {});
}

for (const event of ['pointerdown', 'pointerup', 'touchstart', 'keydown']) {
  document.addEventListener(event, enableClickAudio, { capture: true, passive: true });
}

function playScoreClicks(count) {
  if (!count || !clickBuffer || clickAudio.state !== 'running') return;
  const now = clickAudio.currentTime;
  for (let i = 0; i < count; i++) {
    const source = clickAudio.createBufferSource();
    source.buffer = clickBuffer;
    source.connect(clickAudio.destination);
    source.start(now + i * .013);
  }
}

function position(event, ring) {
  const x = event.clientX - (ring.left + ring.width / 2);
  const y = event.clientY - (ring.top + ring.height / 2);
  return { radius: Math.hypot(x, y), angle: Math.atan2(y, x) };
}

function preview() {
  const count = gesture.amount;
  const label = count < 0 ? '−' + Math.abs(count) : '+' + count;
  $('delta').value = label;
  gesture.badge.textContent = label;
}

function start(event, index) {
  if (editing || gesture || event.button !== 0) return;
  stopDraw();
  const card = event.currentTarget;
  const ring = $('dial').getBoundingClientRect();
  const { angle, radius } = position(event, ring);
  const onGuide = radius >= ring.width * .18 && radius <= ring.width * .66;
  gesture = {
    id: event.pointerId, card, index, ring, badge: card.querySelector('.drag-delta'),
    angle: onGuide ? angle : null,
    startX: event.clientX, startY: event.clientY, x: 0, y: 0, rotation: 0, amount: 0
  };
  card.setPointerCapture(event.pointerId);
  card.parentElement.classList.add('moving');
  $('seats').classList.add('scoring');
  card.classList.add('active');
  $('dial').classList.add('active');
  $('deltaName').textContent = players[index].name;
  $('deltaDisplay').hidden = false;
  preview();
}

function move(event) {
  if (gesture?.id !== event.pointerId) return;
  gesture.x = event.clientX - gesture.startX;
  gesture.y = event.clientY - gesture.startY;
  gesture.card.style.transform = `translate(${gesture.x}px, ${gesture.y}px)`;
  const samples = event.getCoalescedEvents?.();
  let clicks = 0;
  for (const sample of samples?.length ? samples : [event]) {
    const { radius, angle } = position(sample, gesture.ring);
    if (radius < gesture.ring.width * .18) {
      gesture.angle = null;
      continue;
    }
    if (gesture.angle === null && radius > gesture.ring.width * .66) continue;
    if (gesture.angle !== null) {
      const change = angle - gesture.angle;
      gesture.rotation += Math.atan2(Math.sin(change), Math.cos(change));
      const points = gesture.rotation * 10 / (Math.PI * 2);
      const amount = Math.sign(points) * Math.round(Math.abs(points)) * scoreStep;
      clicks += Math.abs(amount - gesture.amount) / scoreStep;
      gesture.amount = amount;
    }
    gesture.angle = angle;
  }
  playScoreClicks(clicks);
  preview();
}

function finish(event, commit) {
  if (gesture?.id !== event.pointerId) return;
  if (commit) move(event);
  const { card, index, amount, x, y } = gesture;
  const slot = card.parentElement;
  gesture = null;
  card.classList.remove('active');
  slot.classList.remove('moving');
  $('seats').classList.remove('scoring');
  $('dial').classList.remove('active');
  $('deltaDisplay').hidden = true;
  card.style.removeProperty('transform');
  if ((x || y) && !reducedMotion.matches) {
    slot.classList.add('returning');
    const animation = card.animate([
      { transform: `translate(${x}px, ${y}px)` },
      { transform: 'translate(0, 0)' }
    ], { duration: 180, easing: 'cubic-bezier(.2, .75, .3, 1)' });
    const settle = () => slot.classList.remove('returning');
    animation.onfinish = settle;
    animation.oncancel = settle;
  }
  if (commit) changeScore(index, amount, card.querySelector('.score'), true);
}

function swap(from, to) {
  if (to === from || to < 0 || to >= players.length) return;
  [players[from], players[to]] = [players[to], players[from]];
  if (lastChange?.type === 'score') {
    if (lastChange.index === from) lastChange.index = to;
    else if (lastChange.index === to) lastChange.index = from;
  } else if (lastChange?.type === 'reset') {
    const { scores } = lastChange;
    [scores[from], scores[to]] = [scores[to], scores[from]];
  }
  save();
  render(to);
}

function dragSeat(card, index) {
  const slot = card.parentElement;
  const distance = event => Math.hypot(event.clientX - dragging.x, event.clientY - dragging.y);

  card.addEventListener('pointerdown', event => {
    if (dragging || event.button !== 0) return;
    dragging = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      moved: false, target: null
    };
    card.setPointerCapture(event.pointerId);
  });

  function moveSeat(event) {
    if (dragging?.id !== event.pointerId || (!dragging.moved && distance(event) < 8)) return;
    dragging.moved = true;
    slot.classList.add('seat-drag');
    card.style.transform = `translate(${event.clientX - dragging.x}px, ${event.clientY - dragging.y}px)`;
    dragging.target?.classList.remove('target');
    dragging.target = document.elementFromPoint(event.clientX, event.clientY)?.closest('.slot');
    dragging.target?.classList.add('target');
  }

  function end(event, commit) {
    if (dragging?.id !== event.pointerId) return;
    if (commit) moveSeat(event);
    const { moved, target } = dragging;
    dragging = null;
    target?.classList.remove('target');
    slot.classList.remove('seat-drag');
    card.style.removeProperty('transform');
    if (!commit) return;
    if (!moved) settings(index);
    else if (target) swap(index, Number(target.dataset.index));
  }

  card.addEventListener('pointermove', moveSeat);
  card.addEventListener('pointerup', event => end(event, true));
  card.addEventListener('pointercancel', event => end(event, false));
  card.addEventListener('lostpointercapture', event => end(event, false));
  card.addEventListener('click', event => {
    if (event.detail === 0 && !$('settings').open) settings(index);
  });
  card.addEventListener('keydown', event => {
    const movement = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (movement && !dragging) {
      event.preventDefault();
      swap(index, (index + movement + players.length) % players.length);
    }
  });
}

function settings(index) {
  selected = index;
  const player = players[index];
  const unused = tones.map((_, color) => color).filter(color =>
    !players.some(player => player?.color === color)
  );
  const color = player?.color ?? unused[Math.floor(Math.random() * unused.length)];
  $('settings').setAttribute('aria-label', player ? 'プレイヤー設定' : 'プレイヤーを追加');
  $('name').value = player?.name ?? '';
  $('palette').querySelector(`input[value="${color}"]`).checked = true;
  $('settings').showModal();
  $('name').focus();
}

async function removePlayer(index) {
  if (!await confirmAction('このプレイヤーを削除する？', '削除', true)) return;
  players[index] = null;
  if (lastChange?.type === 'score' && lastChange.index === index) lastChange = null;
  if (lastChange?.type === 'reset') lastChange.scores[index] = 0;
  save();
  render(index);
}

function render(focusIndex) {
  stopDraw();
  const slots = players.map((player, index) => {
    const slot = make('div', 'slot');
    slot.dataset.index = index;
    if (!player) {
      const empty = make(editing ? 'button' : 'div', 'empty', editing ? '＋' : undefined);
      if (editing) {
        empty.setAttribute('aria-label', 'この席にプレイヤーを追加');
        empty.onclick = () => settings(index);
      }
      slot.append(empty);
      return slot;
    }
    player.id ??= crypto.randomUUID();
    const card = make('button', 'player');
    card.style.setProperty('--tone', tones[player.color]);
    const score = make('strong', 'score');
    showScore(score, player.score);
    card.append(make('span', 'name', player.name), score);
    if (rounds.length) {
      const total = make('span', 'round-total', String(pastPoints(player.id) + player.score));
      total.title = '合計得点';
      card.append(total);
    }
    card.addEventListener('contextmenu', event => event.preventDefault());
    if (editing) {
      const remove = make('button', 'remove-player', '−');
      remove.setAttribute('aria-label', player.name + ' を削除');
      remove.onclick = () => removePlayer(index);
      slot.append(card, remove);
      dragSeat(card, index);
    } else {
      if (scoreMethod === 'tap') {
        card.classList.add('tap-scoring');
        card.onclick = () => {
          stopDraw();
          changeScore(index, scoreStep, score, true);
        };
      } else {
        const badge = make('span', 'drag-delta');
        badge.setAttribute('aria-hidden', 'true');
        card.append(badge);
        card.addEventListener('pointerdown', event => start(event, index));
        card.addEventListener('pointermove', move);
        card.addEventListener('pointerup', event => finish(event, true));
        card.addEventListener('pointercancel', event => finish(event, false));
        card.addEventListener('lostpointercapture', event => finish(event, false));
      }
      card.addEventListener('keydown', event => {
        const amount = { '+': 1, '-': -1, ArrowUp: 1, ArrowDown: -1 }[event.key];
        if (amount && !gesture) {
          event.preventDefault();
          changeScore(index, amount * scoreStep, score);
        }
      });
      slot.append(card);
    }
    return slot;
  });
  slots.forEach((slot, position) => {
    const angle = position * 2 * Math.PI / slots.length - Math.PI / 2;
    slot.style.setProperty('--seat-x', (50 + 36 * Math.cos(angle)) + '%');
    slot.style.setProperty('--seat-y', (50 + 36 * Math.sin(angle)) + '%');
  });
  $('seats').replaceChildren(...slots.filter((_, index) => editing || players[index]));
  const editLabel = editing ? '完了' : '設定';
  $('edit').setAttribute('aria-label', editLabel);
  $('edit').setAttribute('aria-pressed', String(editing));
  $('edit').title = editLabel;
  $('scorePanel').classList.toggle('is-editing', editing);
  $('undo').disabled = !lastChange;
  $('undo').hidden = editing;
  $('presets').hidden = !editing;
  $('scoreMode').hidden = !editing;
  renderScoreMode();
  $('editActions').hidden = !editing;
  $('roundActions').hidden = editing;
  $('roundHistory').hidden = !rounds.length;
  $('roundLabel').hidden = !rounds.length;
  $('roundNumber').textContent = rounds.length + 1;
  $('nextRound').disabled = !players.some(Boolean);
  $('deletePlayers').disabled = !players.some(Boolean);
  $('drawPlayer').hidden = editing || !players.some(Boolean);
  if (document.activeElement === document.body || editing) {
    slots[focusIndex]?.querySelector('button')?.focus();
  }
}

const modeDialog = $('scoreModeDialog');
const modeForm = $('scoreModeForm');
closeOnOutsideTap(modeDialog);

function renderScoreMode() {
  const button = $('scoreMode');
  const label = methods[scoreMethod] + ' +' + scoreStep;
  button.querySelector('use').setAttribute('href', '#mode-' + scoreMethod);
  $('scoreModeValue').textContent = '+' + scoreStep;
  button.setAttribute('aria-label', '加点モードを設定（現在 ' + label + '）');
  button.title = label;
}

$('scoreMode').onclick = () => {
  if (!editing || dragging) return;
  modeForm.elements.method.value = scoreMethod;
  modeForm.elements.step.value = String(scoreStep);
  modeDialog.showModal();
};

modeForm.onsubmit = event => {
  event.preventDefault();
  scoreMethod = modeForm.elements.method.value;
  scoreStep = Number(modeForm.elements.step.value);
  save();
  renderScoreMode();
  modeDialog.close();
};

$('edit').onclick = () => {
  if (gesture || dragging) return;
  editing = !editing;
  render();
};
$('undo').onclick = () => {
  if (!lastChange || gesture || dragging) return;
  if (lastChange.type === 'preset' || lastChange.type === 'deletePlayers') {
    players = lastChange.players;
    rounds = lastChange.rounds ?? [];
  } else if (lastChange.type === 'round') {
    const previous = rounds.pop();
    players.forEach(player => {
      if (player) player.score = previous?.find(entry => entry.id === player.id)?.score ?? 0;
    });
  } else if (lastChange.type === 'score' && players[lastChange.index]) {
    players[lastChange.index].score = lastChange.score;
  } else if (lastChange.type === 'reset') {
    rounds = lastChange.rounds ?? [];
    players.forEach((player, index) => {
      if (player) player.score = lastChange.scores[index] ?? 0;
    });
  }
  lastChange = null;
  save();
  render();
};
$('reset').onclick = async () => {
  const message = rounds.length ? '全ラウンドの得点をリセットする？' : '全員の得点を0にする？';
  if (await confirmAction(message, 'リセット', true)) {
    lastChange = { type: 'reset', scores: players.map(player => player?.score ?? 0), rounds };
    rounds = [];
    players.forEach(player => { if (player) player.score = 0; });
    save();
    render();
  }
};
$('deletePlayers').onclick = async () => {
  if (!await confirmAction('全プレイヤーを削除する？', '削除', true)) return;
  lastChange = { type: 'deletePlayers', players, rounds };
  rounds = [];
  players = players.map(() => null);
  save();
  render();
};

function closeOnOutsideTap(dialog) {
  if (dialog.closedBy === 'any') return;
  let pressedOutside = false;
  function isOutside(event) {
    const bounds = dialog.getBoundingClientRect();
    return event.target === dialog && (
      event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom
    );
  }
  dialog.addEventListener('pointerdown', event => { pressedOutside = isOutside(event); });
  dialog.addEventListener('click', event => {
    if (pressedOutside && isOutside(event)) dialog.close();
    pressedOutside = false;
  });
}

const confirmDialog = $('confirmDialog');
closeOnOutsideTap(confirmDialog);

function confirmAction(message, acceptLabel, destructive = false) {
  $('confirmMessage').textContent = message;
  const accept = $('confirmAccept');
  accept.textContent = acceptLabel;
  accept.classList.toggle('destructive', destructive);
  confirmDialog.returnValue = '';
  return new Promise(resolve => {
    confirmDialog.addEventListener('close', () => resolve(confirmDialog.returnValue === 'accept'), { once: true });
    confirmDialog.showModal();
  });
}

const roundDialog = $('roundDialog');
const roundTable = $('roundTable');
closeOnOutsideTap(roundDialog);
$('closeRounds').onclick = () => roundDialog.close();

$('nextRound').onclick = () => {
  if (editing || gesture || dragging || !players.some(Boolean)) return;
  const recorded = players.filter(Boolean).map(({ id, name, score }) => ({ id, name, score }));
  rounds.push(recorded);
  lastChange = { type: 'round' };
  players.forEach(player => { if (player) player.score = 0; });
  save();
  render();
};

$('roundHistory').onclick = () => {
  if (editing || gesture || !rounds.length) return;
  const current = players.filter(Boolean);
  const columns = [...rounds, current].map(round => new Map(round.map(entry => [entry.id, entry])));
  const roster = new Map(current.map(player => [player.id, player.name]));
  for (const round of [...rounds].reverse()) {
    for (const { id, name } of round) {
      if (!roster.has(id)) roster.set(id, name);
    }
  }

  roundTable.replaceChildren();
  const header = roundTable.createTHead().insertRow();
  const labels = ['プレイヤー', ...columns.map((_, index) => 'R' + (index + 1)), 'Σ'];
  for (const label of labels) {
    const cell = make('th', '', label);
    cell.scope = 'col';
    header.append(cell);
  }
  header.lastElementChild.setAttribute('aria-label', '合計得点');
  const body = roundTable.createTBody();
  const standings = [...roster].map(([id, name]) => {
    const scores = columns.map(column => column.get(id)?.score);
    return { name, scores, total: scores.reduce((sum, score) => sum + (score ?? 0), 0) };
  }).sort((a, b) => b.total - a.total);
  for (const { name, scores, total } of standings) {
    const row = body.insertRow();
    const heading = make('th', '', name);
    heading.scope = 'row';
    row.append(heading);
    for (const score of scores) row.insertCell().textContent = score ?? '–';
    row.insertCell().textContent = total;
  }
  roundDialog.showModal();
  $('roundScroll').scrollLeft = 0;
};

const presetDialog = $('presetDialog');
const presetSaveDialog = $('presetSaveDialog');
const presetList = $('presetList');
closeOnOutsideTap(presetDialog);
closeOnOutsideTap(presetSaveDialog);

function renderPresets() {
  presetList.replaceChildren(...presets.map((preset, index) => {
    const row = make('div', 'preset-row');
    const button = make('button', 'preset-item', preset.name);
    button.type = 'button';
    button.onclick = async () => {
      if (!await confirmAction('プレイヤーと得点がリセットされます', '読み込む')) return;
      lastChange = { type: 'preset', players, rounds };
      rounds = [];
      players = preset.seats.map(seat => seat ? { ...seat, score: 0 } : null);
      save();
      presetDialog.close();
      render();
    };
    const remove = make('button', 'preset-remove', '−');
    remove.type = 'button';
    remove.setAttribute('aria-label', preset.name + ' を削除');
    remove.onclick = async () => {
      if (!await confirmAction(`「${preset.name}」を削除する？`, '削除', true)) return;
      presets.splice(index, 1);
      save();
      renderPresets();
      const next = presetList.children[Math.min(index, presets.length - 1)];
      (next?.querySelector('.preset-remove') ?? $('newPreset')).focus();
    };
    row.append(button, remove);
    return row;
  }));
}

$('presets').onclick = () => {
  if (!editing || dragging) return;
  renderPresets();
  presetDialog.showModal();
};

$('newPreset').onclick = () => {
  presetDialog.close();
  $('presetName').value = '';
  presetSaveDialog.showModal();
};
$('presetForm').onsubmit = event => {
  event.preventDefault();
  const name = $('presetName').value.trim();
  if (!name) {
    $('presetName').focus();
    return;
  }
  const seats = players.map(player => player ? { name: player.name, color: player.color } : null);
  presets.unshift({ name, seats });
  save();
  presetSaveDialog.close();
};

const dialog = $('settings');
closeOnOutsideTap(dialog);
$('name').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    dialog.close();
  }
});
dialog.addEventListener('close', () => {
  const player = players[selected];
  const name = $('name').value.trim() || player?.name || 'プレイヤー ' + (selected + 1);
  const color = Number($('palette').querySelector('input:checked').value);
  players[selected] = { id: player?.id ?? crypto.randomUUID(), name, score: player?.score ?? 0, color };
  save();
  render(selected);
});

paletteOrder.forEach(index => {
  const name = colorNames[index];
  const label = make('label', 'swatch');
  label.style.setProperty('--swatch', tones[index]);
  label.title = name;
  const radio = make('input', 'swatch-radio');
  radio.type = 'radio';
  radio.name = 'color';
  radio.value = index;
  radio.setAttribute('aria-label', name);
  radio.addEventListener('click', () => {
    if (dialog.open) dialog.close();
  });
  label.append(radio);
  $('palette').append(label);
});

// Safari can deliver native pinch events separately from pointer events.
for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, event => event.preventDefault(), { passive: false });
}

const toolTabs = [...document.querySelectorAll('.tool-tabs [role="tab"]')];

function selectTool(activeTab) {
  if (activeTab.id === 'rouletteTab' && $('roulettePanel').hidden) {
    const rare = Math.random() < .10;
    $('spinnerDefault').toggleAttribute('hidden', rare);
    $('spinnerRare').toggleAttribute('hidden', !rare);
  }
  if (activeTab.id !== 'scoreTab') stopDraw();
  if (activeTab.id === 'timerTab') prepareTimerVoice();
  for (const tab of toolTabs) {
    const active = tab === activeTab;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !active;
  }
}

toolTabs.forEach((tab, index) => {
  tab.onclick = () => selectTool(tab);
  tab.onkeydown = event => {
    const count = toolTabs.length;
    const destination = {
      ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count,
      Home: 0, End: count - 1
    }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    selectTool(toolTabs[destination]);
    toolTabs[destination].focus();
  };
});

function stopDraw() {
  if (!draw) return;
  cancelAnimationFrame(draw.frame);
  draw.blink?.cancel();
  draw.highlight?.classList.remove('draw-highlight');
  draw = null;
  $('drawPlayer').removeAttribute('aria-disabled');
}

$('drawPlayer').onclick = () => {
  if (gesture || dragging || editing || draw) return;
  const cards = [...$('seats').querySelectorAll('.player')];
  if (!cards.length) return;
  const winner = Math.floor(Math.random() * cards.length);
  const steps = cards.length * 3 + winner;
  const started = performance.now();
  const outcome = $('drawResult');
  outcome.textContent = '';
  $('drawPlayer').setAttribute('aria-disabled', 'true');
  draw = { frame: 0, blink: null, highlight: null };

  function highlight(card) {
    if (card === draw.highlight) return;
    draw.highlight?.classList.remove('draw-highlight');
    draw.highlight = card;
    card.classList.add('draw-highlight');
  }

  function advance(now) {
    const progress = Math.min(1, Math.max(0, (now - started) / 1400));
    if (progress < 1) {
      const step = Math.min(steps - 1, Math.floor(steps * (1 - (1 - progress) ** 1.5)));
      if (!reducedMotion.matches) highlight(cards[step % cards.length]);
      draw.frame = requestAnimationFrame(advance);
      return;
    }
    const card = cards[winner];
    highlight(card);
    outcome.textContent = '抽選結果 ' + players[Number(card.parentElement.dataset.index)].name;
    const color = getComputedStyle(card).outlineColor;
    draw.blink = card.animate([
      { outlineColor: color, offset: 0, easing: 'steps(1, end)' },
      { outlineColor: reducedMotion.matches ? color : 'transparent', offset: .55 },
      { outlineColor: reducedMotion.matches ? color : 'transparent', offset: 1 }
    ], { duration: 600, iterations: 3 });
    draw.blink.onfinish = stopDraw;
  }
  draw.frame = requestAnimationFrame(advance);
};

// Also suppress the page's native bounce in older iOS browsers.
document.querySelector('main').addEventListener('touchmove', event => {
  if (event.cancelable) event.preventDefault();
}, { passive: false });

let spinAngle = 0;
let spinning = false;
$('spin').onclick = async () => {
  if (spinning) return;
  spinning = true;
  $('spin').setAttribute('aria-disabled', 'true');
  const target = Math.random() * 360;
  const travel = (target - spinAngle + 360) % 360;
  const arrow = $('rouletteArrow');
  const from = `rotate(${spinAngle}deg)`;
  const to = reducedMotion.matches ? from : `rotate(${spinAngle + 4 * 360 + travel}deg)`;
  await arrow.animate([
    { transform: from }, { transform: to }
  ], { duration: 2000, easing: 'cubic-bezier(.12, .7, .2, 1)' }).finished;
  spinAngle = target;
  arrow.style.transform = `rotate(${spinAngle}deg)`;
  spinning = false;
  $('spin').setAttribute('aria-disabled', 'false');
};

const timerWheels = [
  { element: $('timerMinutes'), value: 1, max: 99 },
  { element: $('timerSeconds'), value: 0, max: 59 }
];
const timerStart = $('timerStart');
const timerCountdown = $('timerCountdown');
timerCountdown.checked = countdownEnabled;
timerCountdown.onchange = () => {
  countdownEnabled = timerCountdown.checked;
  save();
};
const timerCueDialog = $('timerCueDialog');
const timerCueList = $('timerCueOptions');
closeOnOutsideTap(timerCueDialog);

function renderTimerCueOptions() {
  timerCueList.replaceChildren(...timerCueOptions.map(option => {
    const label = make('label', 'countdown-option', option.label);
    const checkbox = make('input', 'countdown-check');
    checkbox.type = 'checkbox';
    checkbox.value = option.id;
    checkbox.checked = enabledTimerCueIds.includes(option.id);
    label.append(checkbox);
    return label;
  }));
}

$('timerCueSettings').onclick = () => {
  renderTimerCueOptions();
  timerCueDialog.showModal();
};
$('closeTimerCueSettings').onclick = () => timerCueDialog.close();
timerCueList.onchange = () => {
  enabledTimerCueIds = [...timerCueList.querySelectorAll('input:checked')].map(input => input.value);
  save();
};
$('resetTimerCues').onclick = () => {
  enabledTimerCueIds = [...defaultTimerCueIds];
  save();
  renderTimerCueOptions();
};

const timerClipNames = timerCueOptions.flatMap(option => Object.values(option.clips));
const timerVoiceBuffers = new Map();
let timerVoiceLoading;
let timerStarting = false;

function prepareTimerVoice() {
  if (!clickAudio) return;
  timerVoiceLoading ??= Promise.all(timerClipNames.map(async clip => {
    try {
      const response = await fetch(`./audio/countdown-${clip}.wav`);
      if (!response.ok) return;
      const buffer = await clickAudio.decodeAudioData(await response.arrayBuffer());
      timerVoiceBuffers.set(clip, buffer);
    } catch {
      // Use the existing cue if this voice clip is unavailable.
    }
  }));
  return timerVoiceLoading;
}
const timerPanel = $('timerPanel');
const timerRun = $('timerRun');
const timerTime = $('timerTime');
const timerReadout = $('timerReadout');
const timerStatus = $('timerStatus');
const timerReset = $('timerReset');
let timerTotal = 0;
let timerRemaining = 0;
let timerDeadline = 0;
let timerFrame = 0;
let timerCueTimeout = 0;
let pendingTimerCues = [];
let activeTimerClips = {};
let timerState = 'setup';

const twoDigits = value => String(value).padStart(2, '0');

function showWheel(wheel, value) {
  const { element, max } = wheel;
  wheel.value = Math.max(0, Math.min(max, value));
  element.setAttribute('aria-valuenow', wheel.value);
  element.querySelector('.wheel-before').textContent = wheel.value > 0 ? twoDigits(wheel.value - 1) : '';
  element.querySelector('.wheel-current').textContent = twoDigits(wheel.value);
  element.querySelector('.wheel-after').textContent = wheel.value < max ? twoDigits(wheel.value + 1) : '';
  timerStart.disabled = timerStarting || timerWheels.every(part => part.value === 0);
}

for (const wheel of timerWheels) {
  const { element } = wheel;
  let swipe = null;
  showWheel(wheel, wheel.value);
  element.addEventListener('pointerdown', event => {
    if (event.button !== 0 || swipe) return;
    swipe = { id: event.pointerId, y: event.clientY, value: wheel.value };
    element.setPointerCapture(event.pointerId);
  });
  const moveWheel = event => {
    if (swipe?.id !== event.pointerId) return;
    const steps = Math.trunc((swipe.y - event.clientY) / 24);
    showWheel(wheel, swipe.value + steps);
  };
  element.addEventListener('pointermove', moveWheel);
  element.addEventListener('pointerup', event => {
    if (swipe?.id !== event.pointerId) return;
    moveWheel(event);
    swipe = null;
  });
  element.addEventListener('lostpointercapture', () => { swipe = null; });
  element.addEventListener('keydown', event => {
    const value = { ArrowUp: wheel.value + 1, ArrowDown: wheel.value - 1, Home: 0, End: wheel.max }[event.key];
    if (value === undefined) return;
    event.preventDefault();
    showWheel(wheel, value);
  });
}

function updateTimer() {
  const seconds = Math.ceil(timerRemaining / 1000);
  const readout = twoDigits(Math.floor(seconds / 60)) + ':' + twoDigits(seconds % 60);
  if (timerReadout.textContent !== readout) timerReadout.textContent = readout;
  timerPanel.style.setProperty('--water-level', (timerRemaining / timerTotal * 100) + '%');
}

function setTimerState(state) {
  timerState = state;
  timerPanel.dataset.state = state;
  $('timerSetup').hidden = state !== 'setup';
  timerRun.hidden = state === 'setup';
  timerReset.hidden = state === 'running';
  timerTime.setAttribute('aria-label', state === 'paused' ? 'タイマーを再開' : state === 'done' ? '時間切れ' : 'タイマーを一時停止');
  timerTime.setAttribute('aria-disabled', String(state === 'done'));
}

let timerWhistleBuffer;

function playTimerWhistle() {
  if (!timerWhistleBuffer) {
    const sampleRate = clickAudio.sampleRate;
    const duration = .8;
    timerWhistleBuffer = clickAudio.createBuffer(1, Math.round(sampleRate * duration), sampleRate);
    const samples = timerWhistleBuffer.getChannelData(0);
    let phase = 0;
    let air = 0;
    for (let index = 0; index < samples.length; index++) {
      const time = index / sampleRate;
      const attack = Math.min(1, time / .055);
      const release = Math.min(1, (duration - time) / .14);
      const flutter = .68 + .32 * Math.sin(2 * Math.PI * 29 * time);
      const pitch = 2730 + 280 * attack + 90 * Math.sin(2 * Math.PI * 29 * time);
      phase += 2 * Math.PI * pitch / sampleRate;
      const noise = Math.random() * 2 - 1;
      air += .24 * (noise - air);
      const tone = .16 * Math.sin(phase) + .051 * Math.sin(phase * 1.14);
      samples[index] = attack * release * flutter * (tone + .037 * (noise - air));
    }
  }
  const source = clickAudio.createBufferSource();
  source.buffer = timerWhistleBuffer;
  source.connect(clickAudio.destination);
  source.start();
}

function playTimerCue(seconds) {
  if (clickAudio?.state !== 'running') return;
  if (seconds === 0) {
    playTimerWhistle();
    return;
  }
  const speech = timerVoiceBuffers.get(activeTimerClips[seconds]);
  if (speech) {
    const source = clickAudio.createBufferSource();
    source.buffer = speech;
    source.connect(clickAudio.destination);
    source.start();
    return;
  }
  const now = clickAudio.currentTime;
  const tone = clickAudio.createOscillator();
  const volume = clickAudio.createGain();
  tone.connect(volume).connect(clickAudio.destination);
  volume.gain.setValueAtTime(.0001, now);
  tone.frequency.value = seconds > 10 ? 523 : 740;
  volume.gain.exponentialRampToValueAtTime(.18, now + .012);
  volume.gain.exponentialRampToValueAtTime(.0001, now + .12);
  tone.start(now);
  tone.stop(now + .12);
}

function finishTimer() {
  if (timerState !== 'running') return;
  cancelAnimationFrame(timerFrame);
  clearTimeout(timerCueTimeout);
  timerRemaining = 0;
  updateTimer();
  setTimerState('done');
  timerStatus.textContent = '時間切れ';
  playTimerCue(0);
}

function scheduleTimerCue() {
  const next = pendingTimerCues[0] ?? 0;
  const delay = Math.max(0, Math.ceil(timerDeadline - performance.now() - next * 1000));
  timerCueTimeout = setTimeout(() => {
    if (timerState !== 'running') return;
    const remaining = timerDeadline - performance.now();
    if (remaining <= 0) {
      finishTimer();
      return;
    }
    let cue;
    while (pendingTimerCues.length && remaining <= pendingTimerCues[0] * 1000) {
      cue = pendingTimerCues.shift();
    }
    if (cue !== undefined) playTimerCue(cue);
    scheduleTimerCue();
  }, delay);
}

function tickTimer(now) {
  timerRemaining = Math.max(0, timerDeadline - now);
  if (!timerRemaining) {
    finishTimer();
    return;
  }
  updateTimer();
  timerFrame = requestAnimationFrame(tickTimer);
}

function runTimer() {
  timerDeadline = performance.now() + timerRemaining;
  setTimerState('running');
  timerFrame = requestAnimationFrame(tickTimer);
  scheduleTimerCue();
}

timerStart.onclick = async () => {
  if (timerStarting) return;
  timerTotal = (timerWheels[0].value * 60 + timerWheels[1].value) * 1000;
  if (!timerTotal) return;
  if (countdownEnabled) {
    timerStarting = true;
    timerStart.disabled = true;
    await prepareTimerVoice();
    timerStarting = false;
    timerStart.disabled = timerWheels.every(part => part.value === 0);
  }
  timerRemaining = timerTotal;
  activeTimerClips = countdownEnabled
    ? Object.assign({}, ...timerCueOptions.filter(option => enabledTimerCueIds.includes(option.id)).map(option => option.clips))
    : {};
  pendingTimerCues = Object.keys(activeTimerClips).map(Number)
    .filter(seconds => seconds * 1000 <= timerTotal).sort((a, b) => b - a);
  timerStatus.textContent = '';
  updateTimer();
  runTimer();
  timerTime.focus({ preventScroll: true });
};

timerTime.onclick = () => {
  if (timerState === 'paused') {
    runTimer();
  } else if (timerState === 'running') {
    cancelAnimationFrame(timerFrame);
    clearTimeout(timerCueTimeout);
    timerRemaining = Math.max(0, timerDeadline - performance.now());
    if (timerRemaining) {
      updateTimer();
      setTimerState('paused');
    } else {
      finishTimer();
    }
  }
};

timerReset.onclick = () => {
  setTimerState('setup');
  timerPanel.style.setProperty('--water-level', '100%');
  timerStatus.textContent = '';
  timerStart.focus({ preventScroll: true });
};

const diceDialog = $('diceSettings');
const diceFaces = $('diceFaces');
const diceTotal = $('diceTotal');
const rollButton = $('rollDice');
let rollingDice = false;
const pipPositions = [
  [], [5], [1, 9], [1, 5, 9], [1, 3, 7, 9], [1, 3, 5, 7, 9], [1, 3, 4, 6, 7, 9]
];

function makeCoin(value) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  const rim = document.createElementNS(ns, 'circle');
  rim.setAttribute('cx', '50');
  rim.setAttribute('cy', '50');
  rim.setAttribute('r', '49');
  rim.setAttribute('fill', '#987144');
  const face = rim.cloneNode();
  face.setAttribute('r', '43');
  face.setAttribute('fill', '#e0bd72');
  const digit = document.createElementNS(ns, 'path');
  digit.setAttribute('fill', '#243027');
  digit.setAttribute('fill-rule', 'evenodd');
  digit.setAttribute('d', value === 0
    ? 'M50 33C60 33 66 40 66 50S60 67 50 67 34 60 34 50 40 33 50 33ZM50 42C46 42 45 45 45 50S46 58 50 58 55 55 55 50 54 42 50 42Z'
    : 'M36 40 47 33H57V57H64V67H37V57H45V45L39 48Z');
  svg.append(rim, face, digit);
  return svg;
}

function makeDie(sides, value) {
  const die = make('span', 'die die-' + sides);
  die.dataset.value = value;
  if (sides === 2) {
    die.append(makeCoin(value));
  } else if (sides === 6) {
    for (const position of pipPositions[value]) {
      const pip = make('i', 'die-pip');
      pip.style.gridRow = Math.ceil(position / 3);
      pip.style.gridColumn = ((position - 1) % 3) + 1;
      die.append(pip);
    }
  } else {
    die.textContent = value;
  }
  return die;
}

const previewDie = sides => makeDie(sides, sides === 2 ? 1 : sides);

function configuredDice() {
  return diceSides.flatMap((sides, index) => Array(diceCounts[index]).fill(sides));
}

function showDice(dice) {
  diceFaces.dataset.size = dice.length > 18 ? 'small' : dice.length > 6 ? 'medium' : 'large';
  diceFaces.style.setProperty('--dice-columns', Math.min(dice.length || 1, dice.length > 18 ? 6 : dice.length > 3 ? 4 : 3));
  diceFaces.replaceChildren(...dice);
  rollButton.disabled = !dice.length;
}

function renderDiceOptions() {
  $('diceOptions').replaceChildren(...diceSides.map((sides, index) => {
    const name = sides === 2 ? 'コイン' : 'D' + sides;
    const row = make('div', 'dice-option-row');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    for (let count = 0; count <= 6; count++) {
      const button = make('button', count === 0 ? 'dice-zero' : 'dice-choice', count === 0 ? name : undefined);
      button.type = 'button';
      button.dataset.count = count;
      button.setAttribute('aria-label', name + ' ' + count + '個');
      if (count) {
        button.append(previewDie(sides));
        button.classList.toggle('included', count <= diceCounts[index]);
      }
      button.setAttribute('aria-pressed', String(count === diceCounts[index]));
      button.onclick = () => {
        diceCounts[index] = count;
        save();
        for (const option of row.children) {
          const value = Number(option.dataset.count);
          option.classList.toggle('included', value > 0 && value <= count);
          option.setAttribute('aria-pressed', String(value === count));
        }
        diceTotal.hidden = true;
        showDice(configuredDice().map(previewDie));
      };
      row.append(button);
    }
    return row;
  }));
}

$('diceSettingsButton').onclick = () => {
  if (rollingDice) return;
  renderDiceOptions();
  diceDialog.showModal();
};
$('closeDiceSettings').onclick = () => diceDialog.close();
closeOnOutsideTap(diceDialog);

async function rollDice() {
  const sides = configuredDice();
  if (rollingDice || !sides.length) return;
  rollingDice = true;
  rollButton.setAttribute('aria-busy', 'true');
  diceTotal.hidden = true;
  const dice = sides.map(faces => makeDie(faces, Math.floor(Math.random() * faces) + (faces === 2 ? 0 : 1)));
  for (let index = dice.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [dice[index], dice[other]] = [dice[other], dice[index]];
  }
  showDice(dice);
  const distance = Math.hypot(innerWidth, innerHeight) + 100;
  const jitter = diceFaces.firstElementChild.offsetWidth * (dice.length === 1 ? .52 : .13);
  await Promise.all(dice.map((die, index) => {
    const x = (Math.random() * 2 - 1) * jitter;
    const y = (Math.random() * 2 - 1) * jitter;
    const rotation = (Math.random() * 2 - 1) * 33;
    const end = `translate(${x}px,${y}px) rotate(${rotation}deg)`;
    die.style.transform = end;
    if (reducedMotion.matches) return;

    const angle = Math.random() * Math.PI * 2;
    const entryX = Math.cos(angle) * distance;
    const entryY = Math.sin(angle) * distance;
    const turn = index % 2 === 0 ? 1 : -1;
    return die.animate([
      { transform: `translate(${entryX}px,${entryY}px) rotate(${turn * 670}deg) scale(.65)` },
      { transform: `translate(${x + entryX * .10}px,${y + entryY * .10}px) rotate(${rotation + turn * 65}deg)`, offset: .72 },
      { transform: end }
    ], { duration: 620 + Math.random() * 310, easing: 'cubic-bezier(.14,.56,.27,1)', fill: 'backwards' }).finished;
  }));
  diceTotal.value = String(dice.reduce((sum, die) => sum + Number(die.dataset.value), 0));
  diceTotal.hidden = false;
  rollButton.removeAttribute('aria-busy');
  rollingDice = false;
}

rollButton.onclick = rollDice;
$('dicePanel').addEventListener('click', event => {
  if (!event.target.closest('button')) rollDice();
});
showDice(configuredDice().map(previewDie));

render();
if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  let controller = workers.controller;
  let updateReady = false;
  const registration = workers.register('./sw.js', { updateViaCache: 'none' });

  function refreshIfIdle() {
    if (!updateReady || document.hidden || editing || gesture || dragging || draw ||
        timerState !== 'setup' || timerStarting || spinning || rollingDice || document.querySelector('dialog[open]')) return;
    updateReady = false;
    location.reload();
  }

  function checkForUpdate() {
    if (document.hidden) return;
    refreshIfIdle();
    registration.then(worker => worker.update()).catch(() => {});
  }

  workers.addEventListener('controllerchange', () => {
    if (controller && controller !== workers.controller) updateReady = true;
    controller = workers.controller;
    refreshIfIdle();
  });
  document.addEventListener('visibilitychange', checkForUpdate);
  window.addEventListener('focus', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  registration.catch(() => {});
}
