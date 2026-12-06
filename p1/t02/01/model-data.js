export const categoryInfo = {
  '轨道板':['layers','承托并固定轨道，将列车荷载传递到桥面。'],
  '梁体': ['beam', '跨在相邻支承之间，承托桥面的轨道结构。'],
  '钢轨': ['rail', '引导车轮行进，并把轮轨作用传给下方的轨道结构。'],
  '栏杆': ['railing', '设置在桥面边缘，为桥上人员提供防护。'],
  '墩身': ['pier', '从梁下支承处向下延伸，把上部结构的荷载传给承台。'],
  '桥台': ['abutment', '位于桥的端部，支承端跨梁体并衔接桥梁与路基。'],
  '承台': ['cap', '连接墩台与下方桩群，将上部荷载分配给各根桩。'],
  '桩基': ['pile', '从承台下方向深处延伸，通过桩侧和桩端将荷载传给地基。'],
};

export function stationName(n) {
  if (n === 0) return '衢州台';
  if (n === 15) return '宁德台';
  return n == null ? '上部结构' : n + ' 号墩';
}

export function indexModel(elements) {
  const byId = new Map(elements.map(e => [e.id, e]));
  const byStation = Array.from({ length: 16 }, (_, station) =>
    elements.filter(e => e.station === station));
  const names = new Map();
  const parents = new Map();
  const group = (key, label, icon, children) => ({ key, label, icon, children });
  const items = (parts, numbered) => parts.map((part, i) => {
    let label = part.category;
    if (part.category === '梁体') {
      const length = /(?:24\s*(?:m|米))|(?:32\s*(?:m|米))/i.exec(part.name);
      if (length) label = length[0].replace(/m/i, ' 米') + '梁段';
    }
    if (numbered) label += ' ' + String(i + 1).padStart(2, '0');
    names.set(part.id, label);
    return { key: part.id, label, icon: categoryInfo[part.category][0], item: part };
  });
  const upper = ['梁体', '轨道板', '钢轨', '栏杆'].map(category => {
    const parts = elements.filter(e => e.category === category);
    return group('cat-' + category, category, categoryInfo[category][0], items(parts, true));
  });
  const lower = byStation.map((parts, i) => {
    const fixed = items(parts.filter(e => e.category !== '桩基'), false);
    const piles = parts.filter(e => e.category === '桩基');
    if (piles.length) fixed.push(group('piles-' + i, '桩基', 'pile', items(piles, true)));
    return group('station-' + i, stationName(i), 'pier', fixed);
  });
  const tree = group('root', '双线简支 T 梁桥', 'bridge', [
    group('upper', '上部结构', 'layers', upper),
    group('lower', '下部结构', 'layers', lower),
  ]);
  const walk = (n, trail) => {
    parents.set(n.key, trail);
    n.ids = n.children ? n.children.flatMap(c => walk(c, [...trail, n.key])) : [n.key];
    return n.ids;
  };
  walk(tree, []);
  return { byId, byStation, names, parents, tree };
}
