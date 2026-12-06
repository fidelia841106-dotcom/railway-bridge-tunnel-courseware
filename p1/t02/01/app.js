import { indexModel, categoryInfo, stationName } from './model-data.js';
import { createTrackInfill } from './track-infill.js';
import { createViewport } from './viewport.js';

const $ = selector => document.querySelector(selector);
const state = {
  mode: 'explore', station: 3, selected: null, tool: 'orbit', slice: 0.5,
  expanded: new Set(['root', 'upper', 'lower', 'station-3']),
  hidden: new Set(), query: '', step: 1, question: 0, passed: false,
  finished: false, feedback: '', correct: false,
};
let model, view;
const questions = [
  { title: '找到一座桥台', hint: '转动全桥，在三维视口点选任意一端的桥台。',
    test: e => e.category === '桥台', success: '找到了。桥台位于桥梁端部，连接桥梁与路基。',
    retry: '沿着梁向桥的端部看看，再点一次。' },
  { title: '找到 3 号墩的承台', hint: '观察墩身和下方的桩群，点选连接它们的构件。',
    test: e => e.category === '承台' && e.station === 3,
    success: '找到了。承台连接墩身与下方的桩群。',
    retry: '看看 3 号墩的墩身底部，哪一块构件和多根桩相连？' },
];
const safe = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => '<svg aria-hidden="true" class="icon"><use href="#i-' + name + '"/></svg>';
const itemName = e => (e.station === null ? '' : stationName(e.station) + ' · ') + model.names.get(e.id);
const stationPart = station => model.byStation[station]?.find(e => e.category === '承台');
const isQuiz = () => state.mode === 'quiz';

function renderTree() {
  const tree = $('#component-tree');
  if (isQuiz()) {
    tree.innerHTML = '<div class="tree-instruction">' + icon('crosshair') +
      '<strong>三维点选</strong><p>请直接在三维模型上选择答案。</p></div>';
    return;
  }
  const q = state.query.trim().toLowerCase().replace(/\s+/g, '');
  function branch(n, depth, ancestorMatches = false) {
    const desc = n.item ? itemName(n.item) + n.item.name + n.item.id : n.label;
    const matches = ancestorMatches || (q && desc.toLowerCase().replace(/\s+/g, '').includes(q));
    const open = q || state.expanded.has(n.key);
    const children = n.children && open ? n.children.map(c => branch(c, depth + 1, matches)).join('') : '';
    if (q && !matches && !children) return '';
    const focused = n.key === state.selected;
    const off = n.ids.every(id => state.hidden.has(id));
    const partial = !off && n.ids.some(id => state.hidden.has(id));
    const row = '<div class="tree-row' + (focused ? ' active' : '') + (off ? ' muted' : '') +
      '" data-key="' + safe(n.key) + '" style="--depth:' + depth + ';padding-left:' + (5+depth*11) + 'px">' +
      (n.children ? '<button class="tree-toggle" data-act="toggle" aria-label="' +
        (open ? '折叠' : '展开') + safe(n.label) + '">' + icon(open ? 'chevron-down' : 'chevron') +
        '</button>' : '<span class="tree-toggle"></span>') +
      '<button class="tree-label" data-act="select" title="' + safe(n.item ? itemName(n.item) : n.label) + '">' +
      icon(n.icon) + '<span>' + safe(n.label) + '</span></button>' +
      '<button class="tree-eye" data-act="eye" aria-label="' + (off ? '显示' : '隐藏') + safe(n.label) +
      '" title="' + (partial ? '部分可见' : off ? '已隐藏' : '可见') + '">' + icon(off ? 'eye-off' : 'eye') + '</button></div>';
    return row + children;
  }
  tree.innerHTML = branch(model.tree, 0) || '<p class="empty-note">没有找到相符的构件。</p>';
}
const nodeMap = new Map();
function rememberNodes(n) {
  nodeMap.set(n.key, n);
  n.children?.forEach(rememberNodes);
}
function toggleNode(key) {
  if (state.expanded.has(key)) state.expanded.delete(key);
  else state.expanded.add(key);
  renderTree();
}
function showIds(ids, visible) {
  for (const id of ids) {
    if (visible === !state.hidden.has(id)) continue;
    if (visible) state.hidden.delete(id);
    else state.hidden.add(id);
    view.setVisible(id, visible);
  }
}
function showAll() { showIds([...state.hidden], true); }
function updateSelection(id, focus = true, reveal = false) {
  const item = model.byId.get(id);
  if (!item) return;
  showIds([id], true);
  state.selected = id;
  if (reveal && state.query) {
    state.query = '';
    $('#tree-search').value = '';
  }
  model.parents.get(id).forEach(k => state.expanded.add(k));
  if (item.station !== null) {
    state.station = item.station;
    view.setStation(item.station);
    if (!isQuiz()) state.step = 1;
  } else if (item.category === '梁体' || item.category === '钢轨') {
    const midX = (item.bbox_min[0] + item.bbox_max[0]) / 2;
    let closest = Infinity;
    for (const [n] of model.byStation.entries()) {
      const cap = stationPart(n);
      const distance = Math.abs(midX - (cap.bbox_min[0] + cap.bbox_max[0]) / 2);
      if (distance < closest) { closest = distance; state.station = n; }
    }
    view.setStation(state.station);
  }
  view.select(id, { focus, label: itemName(item) });
  render();
  if (reveal && !isQuiz()) $('#component-tree .active')?.scrollIntoView({block:'nearest'});
}
function goOverview() {
  showAll();
  state.station = 3; state.selected = null; state.step = 0;
  view.select(null); view.setStation(3); view.overview();
  render();
}
function chooseStation(n) {
  if (isQuiz()) return;
  const cap = stationPart(n);
  if (cap) updateSelection(cap.id, true, true);
}
function takeStep(n) {
  if (n === 2) return startQuiz();
  if (state.mode !== 'explore') setMode('explore');
  if (n === 0) return goOverview();
  chooseStation(3);
}
function drawSteps() {
  const data = [['观察全桥','定位两端桥台与跨间桥墩。'],['认识下部结构','观察墩身、承台与桩群。'],['辨认构件','在模型中点选指定构件。']];
  $('#steps').innerHTML = data.map(([title, desc], i) =>
    '<li class="step ' + (i === state.step ? 'current' : i < state.step ? 'done' : '') +
    '"><button type="button" data-step="' + i + '"><span class="step-num">' +
    (i < state.step ? icon('check') : String(i + 1).padStart(2,'0')) +
    '</span><span class="step-copy"><strong>' + title + '</strong><small>' + desc + '</small></span></button></li>'
  ).join('');
}
function fact(label, value) { return '<div><dt>' + safe(label) + '</dt><dd>' + safe(value) + '</dd></div>'; }
function drawDetails() {
  const body = $('#detail-body'), action = $('#panel-action');
  action.disabled = false;
  if (isQuiz()) {
    $('#detail-title').textContent = '构件练习';
    if (state.finished) {
      body.innerHTML = '<div class="quiz-card"><span class="quiz-count">2 / 2</span><h2 class="quiz-title">练习完成</h2><p>你已在真实模型中辨认出桥台和承台。</p></div>';
      action.textContent = '重新练习'; return;
    }
    const q = questions[state.question];
    body.innerHTML = '<div class="quiz-card"><span class="quiz-count">题目 ' + (state.question + 1) +
      ' / 2</span><h2 class="quiz-title">' + q.title + '</h2><p>' + q.hint + '</p>' +
      (state.feedback ? '<div role="status" class="feedback ' + (state.correct ? 'correct' : 'incorrect') +
      '">' + safe(state.feedback) + '</div>' : '') + '</div>';
    action.textContent = state.passed ? (state.question ? '查看结果' : '下一题') : '等待点选';
    action.disabled = !state.passed; return;
  }
  $('#detail-title').textContent = '构件属性';
  const e = model.byId.get(state.selected);
  if (!e) {
    body.innerHTML = '<div class="quiz-card"><span class="quiz-count">全桥视图</span><h2 class="quiz-title">双线简支 T 梁桥</h2><p>点选三维模型中的任意构件，查看它的位置与作用。</p></div>' +
      '<dl class="property-list">' + fact('梁段', '15 个') + fact('桥墩', '14 座') + fact('桥台','衢州台、宁德台') + '</dl>';
    action.textContent = '观察 3 号墩'; return;
  }
  let properties = fact('构件名称', model.names.get(e.id)) + fact('所属位置', stationName(e.station)) +
    fact('主要功能', categoryInfo[e.category][1]);
  if (e.category === '承台') {
    properties += fact('模型厚度', (e.bbox_max[1] - e.bbox_min[1]).toFixed(2) + ' m');
    properties += fact('下方桩数', model.byStation[e.station].filter(p => p.category === '桩基').length + ' 根');
  }
  properties += e.supplemental ? fact('数据来源','教学补建 · 参照原有轨道段') : fact('模型编号', '#' + e.id.replace('ifc_',''));
  body.innerHTML = '<div class="component-drawing" aria-label="选中构件轴测图"></div><dl class="property-list">' + properties + '</dl>';
  view.preview?.(e.id, body.querySelector('.component-drawing'));
  action.textContent = '进入练习';
}
function render() {
  const modeText = {explore:'结构认知', section:'剖切观察', quiz:'构件练习'}[state.mode];
  document.body.dataset.mode = state.mode;
  document.querySelectorAll('[data-mode]').forEach(btn => {
    if (btn === document.body) return;
    btn.classList.toggle('active',btn.dataset.mode === state.mode);
    btn.setAttribute('aria-pressed',String(btn.dataset.mode === state.mode));
  });
  document.querySelectorAll('[data-tool="pan"],[data-tool="orbit"]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tool === state.tool);
    btn.setAttribute('aria-pressed',String(btn.dataset.tool === state.tool));
  });
  $('#clip-controls').hidden = state.mode !== 'section';
  $('#clip-range').value = Math.round(state.slice * 200 - 100);
  $('#tree-search').disabled = isQuiz();
  const selection = model.byId.get(state.selected);
  $('#selection-label').textContent = !isQuiz() && selection ? itemName(selection) : '';
  $('#section-label').textContent = stationName(state.station);
  $('#mode-label').textContent = modeText;
  $('#status-text').textContent = isQuiz() ? '在三维模型上点选作答' : state.mode === 'section' ?
    '拖动剖切滑块观察横断面' : model.originals + ' 个 IFC 构件 · ' + model.additions + ' 个教学补建段';
  renderTree(); drawSteps(); drawDetails();
}
function setMode(mode) {
  if (mode === 'quiz') return startQuiz();
  const wasQuiz = isQuiz();
  state.mode = mode;
  view.setLabels(true);
  if (wasQuiz) {
    state.step = state.selected ? 1 : 0;
    state.feedback = ''; state.finished = false;
  }
  view.setClipping(mode === 'section');
  if (mode === 'section') view.setSlice(state.slice);
  render();
}
function questionSetup(index) {
  state.question = index; state.finished = false; state.passed = false;
  state.correct = false; state.feedback = ''; state.selected = null;
  state.station = 3; view.setStation(3); view.select(null);
  view.setLabels(false);
  if (index === 0) view.overview();
  else view.focusStation(3);
  render();
}
function startQuiz() {
  if($('#soil-mode').value==='solid'){ $('#soil-mode').value='glass';view.setSoil('glass'); }
  showAll(); state.mode = 'quiz'; state.step = 2;
  state.tool = 'orbit'; view.setTool('orbit'); view.setClipping(false);
  questionSetup(0);
}
function pick(id) {
  if (!view || !model.byId.has(id)) return;
  if (!isQuiz()) return updateSelection(id, false, true);
  if (state.passed || state.finished) return;
  const q = questions[state.question], item = model.byId.get(id);
  state.correct = q.test(item);
  if (state.correct) {
    state.passed = true; state.feedback = q.success; state.selected = id;
    if (item.station !== null) { state.station = item.station; view.setStation(item.station); }
    view.setLabels(true); view.select(id, {focus:false,label:itemName(item)});
  } else {
    state.feedback = '你选中了' + item.category + '。' + q.retry;
  }
  render();
}
function bind() {
  $('#soil-mode').addEventListener('change',e=>view.setSoil(e.target.value));
  $('#component-tree').addEventListener('click', event => {
    const row = event.target.closest('[data-key]'), btn = event.target.closest('[data-act]');
    if (!row || !btn || isQuiz()) return;
    const n = nodeMap.get(row.dataset.key);
    if (btn.dataset.act === 'eye') {
      showIds(n.ids, n.ids.every(id => state.hidden.has(id)));
      if (state.hidden.has(state.selected)) { state.selected = null; view.select(null); }
      render(); return;
    }
    if (btn.dataset.act === 'toggle') return toggleNode(n.key);
    if (n.item) return updateSelection(n.key);
    if (n.key.startsWith('station-')) return chooseStation(Number(n.key.slice(8)));
    toggleNode(n.key);
  });
  $('#tree-search').addEventListener('input',e => {state.query = e.target.value; renderTree();});
  document.addEventListener('click', async e => {
    const button = e.target.closest('button');
    if (!button) return;
    const { mode, tool, treeAction, step } = button.dataset;
    if (mode && mode !== state.mode) return setMode(mode);
    if (step != null) return takeStep(Number(step));
    if (tool === 'fullscreen') {
      try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
      catch { $('#status-text').textContent = '可使用 F11 切换浏览器全屏'; }
    } else if (tool === 'reset') {
      state.tool = 'orbit'; view.setTool('orbit');
      if (isQuiz()) { if (!state.finished) questionSetup(state.question); else startQuiz(); }
      else {
        state.slice = 0.5; state.query = ''; $('#tree-search').value = '';
        setMode('explore'); goOverview();
      }
    } else if (tool === 'orbit' || tool === 'pan') {
      state.tool = tool; view.setTool(tool); render();
    }
    if (treeAction && !isQuiz()) {
      state.expanded = treeAction === 'expand' ? new Set(nodeMap.keys()) : new Set(['root']);
      renderTree();
    }
  });
  $('#clip-range').addEventListener('input', e => {
    state.slice = (Number(e.target.value) + 100)/200;
    view.setSlice(state.slice);
  });
  $('#panel-action').addEventListener('click', () => {
    if (!isQuiz()) return state.selected ? startQuiz() : chooseStation(3);
    if (state.finished) return startQuiz();
    if (!state.passed) return;
    if (state.question === 0) questionSetup(1);
    else {state.finished = true; render();}
  });
}
async function boot() {
  const response = await fetch('./assets/meta.json');
  if (!response.ok) throw new Error('无法读取构件清单');
  const meta = await response.json();
  const originals=meta.elements.length;
  const extras=createTrackInfill(meta);
  model = indexModel(meta.elements);model.originals=originals;model.additions=extras.size; rememberNodes(model.tree);
  view = await createViewport({host:$('#viewport'), elevation:$('#elevation-view'),
    section:$('#section-view'), meta,extras, onPick:pick, onStation:chooseStation});
  bind();
  updateSelection(stationPart(3).id, true, true);
  document.body.dataset.ready = 'true';
}
boot().catch(error => {
  console.error(error);
  $('#status-text').textContent = '加载失败';
  $('#viewport').innerHTML = '<div role="alert" class="load-error"><strong>模型暂未载入</strong><p>' +
    safe(error.message) + '</p><p>请通过“启动演示”打开，并使用支持 WebGL 的浏览器。</p><button onclick="location.reload()">重新载入</button></div>';
});
