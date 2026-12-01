'use strict';

/* 待人工拍板：按真实系统的分流规则组织演示数据。
   - 对客外发（external）：AI 草稿，等人批准才发；
   - 不可逆写（irreversible）：只存提案，原工具不执行；
   - 可撤销写（reversible_write）：已直接执行，带乐观锁和撤销参数，可一键撤销；
   - 被规则拦下：不进队列，留痕说明。
   决定只存在本浏览器（localStorage），演示站不会真实执行或外发。 */
(function () {
  const KEY = 'forgelink-crm_approvals_v1';
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const ITEMS = [
    {
      id: 'ap-1', kind: 'draft', effect: 'external', contact: '邓雅琳', company: '博瑞精密机械（常州）', channel: '邮件',
      title: '回复邓雅琳：附技术协议与验收标准',
      body: '邓总您好，附上 MES 数据采集的技术协议模板与验收标准（OEE 采集覆盖率、数据完整率的测试方法与样本量），方便贵司采购同步预审。如需线上答疑，明天 14:00 我这边都方便。',
      why: '对客外发属于“对外动作”，必须人工确认后才发送。引用已确认记忆：关注 OEE 采集覆盖率与交付周期。',
    },
    {
      id: 'ap-2', kind: 'draft', effect: 'external', contact: '何嘉宁', company: '锐驰电机（宁波）', channel: '企业微信',
      title: '回复何嘉宁：确认周四 WMS 联调排期',
      body: '何经理您好，WMS 接口联调清单我们已准备好，周四下午 3 点线上过一遍可以吗？12 台 AGV 的故障工单字段也会一起对齐。',
      why: '对客外发，等人工确认。草稿只引用已确认记忆（12 台 AGV、需与 WMS 打通）。',
    },
    {
      id: 'ap-3', kind: 'proposal', effect: 'irreversible', tool: 'crm_schedule_followup', contact: '孙启航', company: '恒拓汽车零部件（苏州）',
      title: '安排跟进：明天 09:45 电话回访孙启航',
      body: 'crm_schedule_followup { lead: 孙启航 — 焊点视觉质检改造, when: 明天 09:45, channel: 电话, note: 确认焊点缺陷类型与 6 秒节拍 }',
      why: '安排跟进是不可逆动作，Agent 调用后只生成提案，原工具没有执行。时间已避开客户约束：仅工作日 9:30–11:30 接电话。',
    },
    {
      id: 'ap-4', kind: 'proposal', effect: 'irreversible', tool: 'crm_move_lead_stage', contact: '邓雅琳', company: '博瑞精密机械（常州）',
      title: '移阶段：MES 设备数据采集 → 已签约',
      body: 'crm_move_lead_stage { lead: 邓雅琳 — MES 设备数据采集, from: 方案与报价, to: 已签约 }',
      why: '移阶段不可逆，必须人工确认。Agent 在提案理由里写明：客户尚在 5 个工作日采购审批中，建议先不要批准。',
    },
    {
      id: 'ap-5', kind: 'reversible', effect: 'reversible_write', tool: 'crm_update_lead', contact: '何嘉宁', company: '锐驰电机（宁波）',
      title: '已执行：AGV 年度维保金额 ¥126,000 → ¥138,000',
      body: 'crm_update_lead { value_cents: 13800000, expected_updated_at: 写前读到的时间戳 }\n撤销参数（写前旧值）：value_cents = 12600000',
      why: '商机字段修改属于可撤销写：直接执行，但写前记下旧值、带乐观锁。如果之后有人改过这条商机，撤销会被拒绝（409），不会覆盖别人的改动。',
    },
    {
      id: 'ap-6', kind: 'blocked', effect: 'external', contact: '孙启航', company: '恒拓汽车零部件（苏州）',
      title: '已拦截：机器人自动外呼孙启航',
      body: 'Agent 想用自动外呼确认选型方案。',
      why: '客户记忆里有已确认约束“拒绝机器人自动外呼”，系统没有生成提案，直接挡下并留痕。',
    },
  ];

  function loadDecisions() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
  }
  function saveDecisions(d) {
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* ignore */ }
  }
  let decisions = loadDecisions();

  function statusOf(item) {
    const d = decisions[item.id];
    if (item.kind === 'blocked') return 'blocked';
    if (item.kind === 'reversible') return d === 'undone' ? 'undone' : 'executed';
    return d || 'pending';
  }

  function pendingCount() {
    return ITEMS.filter((i) => (i.kind === 'draft' || i.kind === 'proposal') && statusOf(i) === 'pending').length;
  }

  const KIND_BADGE = {
    draft: ['AI 回复草稿 · 待批准', 'info'],
    proposal: ['不可逆动作 · 只存提案', 'warning'],
    reversible: ['可撤销写 · 已执行', 'success'],
    blocked: ['被客户约束拦截', 'error'],
  };
  const STATUS_TEXT = {
    approved: ['已批准（演示站不会真实执行或外发）', 'success'],
    rejected: ['已拒绝', 'outline'],
    undone: ['已撤销，恢复为写前旧值', 'outline'],
  };

  function itemHtml(item, compact) {
    const st = statusOf(item);
    const [kl, kc] = KIND_BADGE[item.kind];
    let actions = '';
    if ((item.kind === 'draft' || item.kind === 'proposal') && st === 'pending') {
      actions = `<button class="btn sm primary" data-ap="approve" data-id="${item.id}">${item.kind === 'draft' ? '批准发送' : '批准执行'}</button>
                 <button class="btn sm" data-ap="reject" data-id="${item.id}">拒绝</button>`;
    } else if (item.kind === 'reversible' && st === 'executed') {
      actions = `<button class="btn sm" data-ap="undo" data-id="${item.id}">撤销</button>`;
    } else if (st === 'blocked') {
      actions = '<span class="badge error">已拦截并留痕，不需要你处理</span>';
    } else if (STATUS_TEXT[st]) {
      const [t, c] = STATUS_TEXT[st];
      actions = `<span class="badge ${c}">${esc(t)}</span>${item.kind !== 'blocked' ? ` <button class="btn sm ghost" data-ap="reset" data-id="${item.id}">恢复</button>` : ''}`;
    }
    return `
      <div class="ap-item ${st !== 'pending' && st !== 'executed' ? 'done' : ''}">
        <div class="ap-head">
          <div><strong>${esc(item.contact)}</strong> <span class="small muted">${esc(item.company)}${item.channel ? ' · ' + esc(item.channel) : ''}</span></div>
          <span class="badge ${kc}">${esc(kl)}</span>
        </div>
        <div class="ap-title">${esc(item.title)}</div>
        ${compact ? '' : `<div class="ap-body ${item.kind === 'draft' ? '' : 'mono'}">${esc(item.body)}</div>
        <div class="small muted" style="margin-top:6px;">${esc(item.why)}</div>`}
        <div class="ap-actions">${actions}</div>
      </div>`;
  }

  function renderActions(state) {
    const pendingMem = state ? state.contacts.reduce((s, c) => s + c.memories.filter((m) => m.status === 'candidate').length, 0) : 0;
    const group = (kind, title, desc) => `
      <div class="ap-group">
        <div class="ap-group-head"><h3>${esc(title)}</h3><span class="small muted">${esc(desc)}</span></div>
        ${ITEMS.filter((i) => i.kind === kind).map((i) => itemHtml(i)).join('')}
      </div>`;
    return `
      <div id="ap-root">
        <div class="page-header">
          <div>
            <h1 class="page-title">待人工拍板</h1>
            <p class="page-desc">Agent 想做的事按风险分流：能撤销的直接做并留后路，撤不回来的和对客外发都在这里等你决定。</p>
          </div>
          <button class="btn" data-nav="/app/replay">看真实系统里的提案回放</button>
        </div>
        <div class="ap-summary">
          <div class="card"><div class="small muted">待你批准</div><div class="kpi-val">${pendingCount()}</div><div class="small muted">回复草稿 + 不可逆提案</div></div>
          <div class="card"><div class="small muted">已执行、可撤销</div><div class="kpi-val">${ITEMS.filter((i) => i.kind === 'reversible' && statusOf(i) === 'executed').length}</div><div class="small muted">商机字段修改</div></div>
          <div class="card"><div class="small muted">被规则拦下</div><div class="kpi-val">${ITEMS.filter((i) => i.kind === 'blocked').length}</div><div class="small muted">没有进入队列</div></div>
          <div class="card"><div class="small muted">待审核客户记忆</div><div class="kpi-val">${pendingMem}</div><div class="small muted"><a href="#/app/ai/memory">去客户记忆确认 →</a></div></div>
        </div>
        ${group('draft', 'AI 回复草稿', '对客外发，批准后才发送')}
        ${group('proposal', '不可逆动作提案', '移阶段、安排跟进：Agent 调用即发起审批，原工具不执行')}
        ${group('reversible', '已执行的可撤销写', '直接执行，带乐观锁与撤销参数')}
        ${group('blocked', '被拦下的动作', '违反已确认的客户约束，不生成提案')}
      </div>`;
  }

  /** 概览页用：最多 n 条待批准事项（紧凑卡片）。 */
  function renderQueuePreview(n) {
    const list = ITEMS.filter((i) => (i.kind === 'draft' || i.kind === 'proposal') && statusOf(i) === 'pending').slice(0, n);
    if (!list.length) return '<div class="small muted" style="padding:16px 0;">全部处理完了。</div>';
    return list.map((i) => itemHtml(i, true)).join('');
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-ap]');
    if (!el) return;
    const id = el.dataset.id;
    const a = el.dataset.ap;
    if (a === 'approve') { decisions[id] = 'approved'; toast('已批准。演示站只记录决定，不会真实执行或外发。'); }
    else if (a === 'reject') { decisions[id] = 'rejected'; toast('已拒绝，Agent 会收到拒绝结果。'); }
    else if (a === 'undo') { decisions[id] = 'undone'; toast('已撤销：带 expected_updated_at 写回旧值。'); }
    else if (a === 'reset') { delete decisions[id]; }
    saveDecisions(decisions);
    if (typeof window.__demoRender === 'function') window.__demoRender();
  });

  window.ApprovalViews = { renderActions, renderQueuePreview, pendingCount, reset() { decisions = {}; saveDecisions(decisions); } };
})();
