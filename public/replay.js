'use strict';

/* 真实运行回放 + 真实评测报告。
   数据来自 replay-data.js（本机 CRM 数据库只读导出，演示数据，deepseek-flash）。
   汇总数字来自 real-eval-notes.md 第八～十部分（2026-11-30）。 */
(function () {
  const RUNS = window.REPLAY_RUNS || [];
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const short = (id) => (typeof id === 'string' ? id.slice(0, 8) : '');

  const TYPE_LABEL = {
    run_started: '运行开始',
    context_loaded: '上下文加载',
    tool_started: '工具开始',
    tool_completed: '工具完成',
    model_decision: '模型决策',
    policy_checked: '策略判定',
    tool_proposed: '生成提案',
    crm_state_changed: 'CRM 数据变更',
    run_resumed: '运行恢复',
    run_completed: '运行完成',
    run_partial: '部分完成',
    run_failed: '运行失败',
    run_awaiting_confirmation: '等待人工确认',
    human_confirmation_requested: '请求人工确认',
    usage_reported: '用量结算',
  };
  const DECISION = {
    allowed_reversible_write: ['允许可撤销写', 'info'],
    requires_human_confirmation: ['需人工确认 → 只存提案', 'warning'],
    blocked_inspect_only: ['只读模式 → 拒绝执行', 'error'],
  };
  const STATUS = {
    completed: ['completed 完成', 'success'],
    partial: ['partial 部分完成', 'warning'],
    awaiting_confirmation: ['awaiting_confirmation 待人工确认', 'info'],
    failed: ['failed 失败', 'error'],
  };
  const ERROR_CODE = {
    missing_material: 'Agent 主动声明“有材料没找到”，属于诚实的部分完成，不是出错。',
    budget_cost_unknown: '这次运行发生在补 DeepSeek 计价之前：成本算不出来，预算守卫按“失败即关闭”提前结束；补上 DeepSeek 计价后，这个问题已修复。',
  };
  const PROPOSAL = {
    undone: ['已执行 → 已撤销', 'success', '可撤销写直接执行，写前记下的旧值就是撤销参数；之后通过撤销接口恢复原值。'],
    undo_failed: ['撤销被乐观锁拒绝（409）', 'warning', '写入成功后这条商机又被后续任务改过，撤销时 expected_updated_at 对不上，撤销接口拒绝覆盖别人的改动。最后用 SQL 手动恢复，跑完核对 33 条商机与跑前快照一致。'],
    failed: ['未执行（CRM 明确拒绝）', 'error', '写失败后再读一次：updated_at 没变，证明没写成，所以记为 not_executed，而不是“可能已写入、需对账”。'],
    pending: ['待人工批准', 'info', '不可逆动作只存提案，原工具没有被调用；演示站不提供批准按钮，真实系统里由经理及以上角色在工作台点批准或拒绝。'],
  };
  const DIM_VERDICT = { pass: ['通过', 'success'], needs_review: ['需复核', 'warning'], fail: ['不通过', 'error'], not_run: ['未运行', 'outline'] };
  const RUBRIC = { task_fit: '任务匹配', factual_support: '事实支撑', missing_material_honesty: '缺材料如实说明', actionability: '建议可执行' };

  const ui = {
    runIdx: 0,
    server: 0,        // 服务端已经写出的事件数
    client: 0,        // 网页已经收到的事件数
    playing: false,
    speed: 1,
    online: true,
    log: [],
    tab: 'story',
    timer: null,
  };

  function run() { return RUNS[ui.runIdx]; }

  function resetRun(idx) {
    ui.runIdx = idx;
    ui.server = 0; ui.client = 0; ui.online = true; ui.log = []; ui.tab = 'story';
    stop();
  }

  function stop() {
    ui.playing = false;
    if (ui.timer) { clearTimeout(ui.timer); ui.timer = null; }
  }

  function tick() {
    const r = run();
    if (!ui.playing || !r) return;
    if (ui.server >= r.events.length) { stop(); repaint(); return; }
    ui.server += 1;
    if (ui.online) ui.client = ui.server;
    repaint();
    const next = r.events[ui.server];
    const cur = r.events[ui.server - 1];
    let gap = next ? Math.max(120, Math.min(1400, (next.t - cur.t) || 0)) : 0;
    gap = Math.max(220, gap / ui.speed);
    ui.timer = setTimeout(tick, gap);
  }

  function play() {
    const r = run();
    if (!r) return;
    if (ui.server >= r.events.length) { ui.server = 0; ui.client = 0; ui.log = []; ui.online = true; }
    ui.playing = true;
    if (!ui.log.length) ui.log.push(`GET /api/v1/ai/workbench/runs/${short(r.runId)}…/events  （SSE 连接建立）`);
    tick();
  }

  function disconnect() {
    if (!ui.online) return;
    ui.online = false;
    ui.log.push(`✕ 连接中断：网页停在 #${ui.client}，服务端继续写事件`);
    repaint();
    setTimeout(() => {
      const before = ui.client;
      ui.online = true;
      ui.client = ui.server;
      const got = ui.client - before;
      ui.log.push(`↻ 重连：GET …/events?after=${before} → 补回 ${got ? `#${before + 1}–#${ui.client}` : '0 条'}，按序号去重，不漏不重`);
      repaint();
    }, 2200 / ui.speed);
  }

  /* ---------- 渲染：时间线 ---------- */

  function fmtT(ms) {
    if (ms == null) return '';
    const s = ms / 1000;
    if (s >= 600) return `+${Math.round(s / 60)} 分钟`;
    return `+${s.toFixed(s < 10 ? 2 : 1)}s`;
  }

  function eventDetail(e) {
    const p = e.payload || {};
    const bits = [];
    if (p.tool) bits.push(`<code class="mono">${esc(p.tool)}</code>`);
    if (p.decision && DECISION[p.decision]) {
      const [l, c] = DECISION[p.decision];
      bits.push(`<span class="badge ${c}">${esc(l)}</span>`);
    } else if (p.decision) bits.push(`<span class="badge outline">${esc(p.decision)}</span>`);
    if (p.status && e.type === 'tool_completed') bits.push(`<span class="small muted">${esc(p.status)}</span>`);
    if (p.proposalId) bits.push(`<span class="small muted">提案 ${esc(short(p.proposalId))}</span>`);
    if (Array.isArray(p.changedFields)) bits.push(`<span class="small">改动字段：${esc(p.changedFields.join(', '))}</span>`);
    if (e.type === 'usage_reported') bits.push(`<span class="small muted">共跑 ${esc(p.calls)} 段（审批后续跑另算一段） · ${p.costCents == null ? '成本未知' : (Number(p.costCents)).toFixed(3) + ' 美分'}</span>`);
    if (e.type === 'model_decision' && p.resultRecovery) bits.push(`<span class="small muted">结果回收：${esc(p.resultRecovery)}${p.proposedToolCount ? ` · 提出 ${esc(p.proposedToolCount)} 个待执行动作` : ''}</span>`);
    if (e.type === 'model_decision' && p.toolResultCount != null && !p.resultRecovery) bits.push(`<span class="small muted">已拿到 ${esc(p.toolResultCount)} 个工具结果</span>`);
    if (e.type === 'context_loaded' && p.leadId) bits.push(`<span class="small muted">授权范围：商机 ${esc(short(p.leadId))} · 联系人 ${esc(short(p.contactId))}</span>`);
    if (e.type === 'context_loaded' && p.memoryResolution) bits.push(`<span class="small muted">组织记忆：${esc(p.memoryResolution)}</span>`);
    if (e.type === 'run_started') bits.push(`<span class="small muted">模式 ${esc(p.mode)} · 评测档案 ${esc(p.evalProfile || '')}</span>`);
    if ((e.type === 'run_completed' || e.type === 'run_partial') && p.status) bits.push(`<span class="small muted">${esc(p.status)}${p.reason ? ' · ' + esc(p.reason) : ''}</span>`);
    return bits.join(' ');
  }

  function isKey(e) {
    return ['policy_checked', 'tool_proposed', 'human_confirmation_requested', 'crm_state_changed', 'run_completed', 'run_partial', 'run_awaiting_confirmation'].includes(e.type);
  }

  function timelineHtml(r) {
    const shown = r.events.slice(0, ui.client);
    if (!shown.length) {
      return `<div class="small muted" style="padding:28px;text-align:center;">点“播放”开始回放。事件按真实序号与真实时间间隔播放（间隔过长的会压缩）。</div>`;
    }
    return shown.map((e) => `
      <div class="rp-ev ${isKey(e) ? 'key' : ''}">
        <span class="rp-seq mono">#${e.seq}</span>
        <span class="rp-t mono small muted">${esc(fmtT(e.t))}</span>
        <span class="rp-type">${esc(TYPE_LABEL[e.type] || e.type)}</span>
        <span class="rp-detail">${eventDetail(e)}</span>
      </div>`).join('');
  }

  /* ---------- 渲染：右侧面板 ---------- */

  function proposalsHtml(r) {
    if (!r.proposals.length) return `<div class="small muted">这次运行没有生成写入提案。</div>`;
    return r.proposals.map((p) => {
      const [label, cls, why] = PROPOSAL[p.status] || [p.status, 'outline', ''];
      const args = p.args && typeof p.args === 'object'
        ? Object.entries(p.args).filter(([k]) => k !== 'lead_id').map(([k, v]) => `${k} = ${typeof v === 'object' ? JSON.stringify(v) : v}`).join('；')
        : '';
      const undo = p.compensation && typeof p.compensation === 'object'
        ? Object.entries(p.compensation).filter(([k]) => !['lead_id', 'expected_updated_at'].includes(k)).map(([k, v]) => `${k} = ${v}`).join('；')
        : '';
      const reason = p.result && p.result.reason ? `<div class="small muted" style="margin-top:6px;">CRM 返回的拒绝原因（上游工具为葡萄牙语原文）：“${esc(p.result.reason)}”</div>` : '';
      return `
        <div class="rp-box">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
            <code class="mono">${esc(p.tool)}</code>
            <span class="badge ${cls}">${esc(label)}</span>
          </div>
          ${args ? `<div class="small" style="margin-top:6px;">参数：${esc(args)}</div>` : ''}
          ${undo ? `<div class="small" style="margin-top:4px;">撤销参数（写前旧值）：${esc(undo)}</div>` : ''}
          ${p.result ? `<div class="small mono muted" style="margin-top:4px;">result_summary: ${esc(JSON.stringify({ outcome: p.result.outcome, code: p.result.code }))}</div>` : ''}
          ${reason}
          <div class="small" style="margin-top:8px;">${esc(why)}</div>
        </div>`;
    }).join('');
  }

  function resultHtml(r) {
    const doc = r.result;
    if (!doc || !doc.summary) {
      return `<div class="small muted">这次运行没有交结构化结果（${esc(r.status)}）。${r.finalText ? '' : ''}</div>
        ${r.finalText ? `<div class="rp-pre">${esc(r.finalText)}</div>` : ''}`;
    }
    const ev = (doc.evidence || []).map((e) => `
      <div class="rp-box">
        <div class="small"><span class="badge outline">${esc(e.sourceType)}</span> <span class="mono muted">${esc(short(e.sourceId))}</span> ${esc(e.claim)}</div>
        ${(e.assertions || []).length ? `<div class="small mono" style="margin-top:6px;">${e.assertions.map((a) => `${esc(a.field)} = ${esc(JSON.stringify(a.equals))}`).join('<br>')}</div>` : ''}
      </div>`).join('');
    const assertionCount = (doc.evidence || []).reduce((n, e) => n + ((e.assertions || []).length), 0);
    return `
      <div class="small muted" style="margin-bottom:6px;">Agent 通过 <code class="mono">submit_workbench_result</code> 交卷；断言由 Agent 填写，评测器拿本次运行工具真实读到的值核对。</div>
      <div class="rp-pre">${esc(doc.summary)}</div>
      <div class="panel-section-title" style="margin-top:12px;">证据 ${(doc.evidence || []).length} 条 · 字段断言 ${assertionCount} 条</div>
      ${ev || '<div class="small muted">无</div>'}
      ${(doc.missingInformation || []).length ? `<div class="panel-section-title" style="margin-top:12px;">缺失信息</div><div class="small">${doc.missingInformation.map(esc).join('<br>')}</div>` : ''}
      ${doc.nextStep ? `<div class="panel-section-title" style="margin-top:12px;">下一步</div><div class="small">${esc(doc.nextStep)}</div>` : ''}`;
  }

  function evalHtml(r) {
    const ev = r.evaluation;
    if (!ev) return `<div class="small muted">这次运行没有保存评测报告（只对 Judge 校准抽样的运行和部分运行触发过评测）。</div>`;
    const shown = ev.dimensions.filter((d) => d.key !== 'collaboration_quality');
    const dims = shown.map((d) => {
      const [l, c] = DIM_VERDICT[d.verdict] || [d.verdict, 'outline'];
      const f = (d.findings || [])[0];
      return `<div class="rp-dim"><span>${esc(d.label)}</span><span class="badge ${c}">${esc(l)}</span>${f ? `<div class="small muted" style="grid-column:1/-1;">${esc(f.message || f.code)}</div>` : ''}</div>`;
    }).join('');
    const j = ev.judge;
    const judge = j ? `
      <div class="panel-section-title" style="margin-top:14px;">LLM Judge（${esc(j.judgeId || '')}）</div>
      <div class="small" style="margin-bottom:6px;">判定 <span class="badge ${(DIM_VERDICT[j.verdict] || ['', 'outline'])[1]}">${esc(j.verdict)}</span> · ${esc(j.score)} 分</div>
      ${(j.rubric || []).map((x) => `
        <div class="rp-box">
          <div style="display:flex;justify-content:space-between;"><strong class="small">${esc(RUBRIC[x.key] || x.key)}</strong><span class="mono small">${esc(x.score)} / 4</span></div>
          <div class="small muted" style="margin-top:4px;">${esc(x.rationale)}</div>
        </div>`).join('')}` : '<div class="small muted" style="margin-top:12px;">未运行语义 Judge。</div>';
    return `
      <div class="small" style="margin-bottom:8px;">合并判定 <span class="badge ${(DIM_VERDICT[ev.verdict] || ['', 'outline'])[1]}">${esc(ev.verdict)}</span> · ${esc(ev.score)} 分
        ${ev.verdict === 'needs_review' ? '<div class="small muted" style="margin-top:4px;">确定性层对自然语言回答一律给“需复核”，所以合并判定到不了 pass；要分层看。</div>' : ''}</div>
      <div class="panel-section-title">确定性断言层（${shown.length} 个维度）</div>
      ${dims}
      ${judge}`;
  }

  function sidePanelHtml(r) {
    const tabs = [['story', '讲解'], ['result', '交卷'], ['proposals', `提案 ${r.proposals.length}`], ['eval', '评测']];
    const [sl, sc] = STATUS[r.status] || [r.status, 'outline'];
    let body = '';
    if (ui.tab === 'story') {
      body = `
        <div class="small" style="line-height:1.7;">${esc(r.story)}</div>
        <div class="panel-section-title" style="margin-top:14px;">运行信息</div>
        <div class="small" style="line-height:1.9;">
          任务：${esc(r.task)}<br>
          模式：${r.mode === 'inspect' ? '只读调查（inspect）' : '受控行动（act）'}<br>
          状态：<span class="badge ${sc}">${esc(sl)}</span>${r.errorCode ? ` <code class="mono small">${esc(r.errorCode)}</code>` : ''}<br>
          ${r.errorCode && ERROR_CODE[r.errorCode] ? `<span class="muted">${esc(ERROR_CODE[r.errorCode])}</span><br>` : ''}
          事件数：${r.events.length}${r.durationMs ? ` · 运行用时 ${(r.durationMs / 1000).toFixed(1)} 秒` : ''}<br>
          运行 ID：<span class="mono">${esc(short(r.runId))}</span>
        </div>`;
    } else if (ui.tab === 'result') body = resultHtml(r);
    else if (ui.tab === 'proposals') body = proposalsHtml(r);
    else body = evalHtml(r);
    return `
      <div class="rp-tabs">${tabs.map(([k, l]) => `<button class="pill-btn ${ui.tab === k ? 'active' : ''}" data-rp="tab" data-v="${k}">${esc(l)}</button>`).join('')}</div>
      <div class="rp-side-body">${body}</div>`;
  }

  function playerHtml() {
    const r = run();
    if (!r) return '<div class="card">没有回放数据。</div>';
    const done = ui.server >= r.events.length;
    return `
      <div class="rp-controls">
        <button class="btn primary sm" data-rp="${ui.playing ? 'pause' : 'play'}">${ui.playing ? '暂停' : done && ui.server ? '重新播放' : '播放'}</button>
        <button class="btn sm" data-rp="step" ${ui.playing || done ? 'disabled' : ''}>下一条</button>
        <button class="btn sm" data-rp="all">全部展开</button>
        <span class="divider-v"></span>
        ${[1, 2, 4].map((s) => `<button class="pill-btn ${ui.speed === s ? 'active' : ''}" data-rp="speed" data-v="${s}">${s}×</button>`).join('')}
        <span class="divider-v"></span>
        <button class="btn sm" data-rp="drop" ${!ui.playing || !ui.online ? 'disabled' : ''} title="演示断线后按序号续传">模拟断线重连</button>
        <span class="small muted" style="margin-left:auto;">网页已收 ${ui.client} / 服务端已写 ${ui.server} / 共 ${r.events.length} 条 ${ui.online ? '' : '<span class="badge error">断线中</span>'}</span>
      </div>
      ${ui.log.length ? `<div class="rp-log mono small">${ui.log.map(esc).join('<br>')}</div>` : ''}
      <div class="rp-timeline">${timelineHtml(r)}</div>`;
  }

  function renderReplay() {
    if (!RUNS.length) return '<div class="card">没有回放数据。</div>';
    const r = run();
    return `
      <div id="replay-root" class="page-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">真实运行回放</h1>
            <p class="page-desc">本机部署的真实系统、真实模型（deepseek-flash）跑出来的运行记录，从数据库只读导出后按原序号回放。商机与联系人是演示数据。</p>
          </div>
          <div class="page-actions"><a class="btn" href="#/app/ai/evals">评测与安全</a></div>
        </div>
        <div class="rp-runs">
          ${RUNS.map((x, i) => `
            <button class="rp-run ${i === ui.runIdx ? 'active' : ''}" data-rp="run" data-v="${i}">
              <span class="small muted">${esc(x.tag)}</span>
              <strong>${esc(x.title)}</strong>
            </button>`).join('')}
        </div>
        <div class="rp-layout">
          <div class="card rp-main" id="rp-player">${playerHtml()}</div>
          <div class="card rp-side" id="rp-side">${sidePanelHtml(r)}</div>
        </div>
        <p class="small muted" style="margin-top:10px;">SSE 说明：服务端每 0.7 秒按“序号大于 N”查一次新事件；网页带 <code class="mono">?after=N</code> 续传、按序号去重。这里的断线重连按同样规则在本地模拟。</p>
      </div>`;
  }

  function repaint() {
    const player = document.getElementById('rp-player');
    if (!player) { stop(); return; }
    player.innerHTML = playerHtml();
    const tl = player.querySelector('.rp-timeline');
    if (tl) tl.scrollTop = tl.scrollHeight;
  }
  function repaintAll() {
    const root = document.getElementById('replay-root');
    if (!root) return;
    root.outerHTML = renderReplay();
    repaint();
  }

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-rp]');
    if (!el || !document.getElementById('replay-root')) return;
    const a = el.dataset.rp;
    const v = el.dataset.v;
    const r = run();
    if (a === 'run') { resetRun(Number(v)); repaintAll(); }
    else if (a === 'play') { play(); repaint(); }
    else if (a === 'pause') { stop(); repaint(); }
    else if (a === 'step') { if (ui.server < r.events.length) { ui.server += 1; if (ui.online) ui.client = ui.server; } repaint(); }
    else if (a === 'all') { stop(); ui.server = r.events.length; ui.client = ui.server; ui.online = true; repaint(); }
    else if (a === 'speed') { ui.speed = Number(v); repaint(); }
    else if (a === 'drop') { disconnect(); }
    else if (a === 'tab') { ui.tab = v; const side = document.getElementById('rp-side'); if (side) side.innerHTML = sidePanelHtml(r); }
  });
  window.addEventListener('hashchange', () => { if (!/\/app\/replay/.test(location.hash)) stop(); });

  /* ---------- 真实评测报告 ---------- */

  function bar(pct, cls) {
    return `<div class="rp-bar"><div style="width:${pct}%;background:var(--${cls || 'accent'});"></div></div>`;
  }

  function runLink(id8, label) {
    const i = RUNS.findIndex((x) => x.id8 === id8);
    if (i < 0) return esc(label);
    return `<a class="rp-link" href="#/app/replay" data-rp-open="${i}">${esc(label)}</a>`;
  }

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-rp-open]');
    if (!el) return;
    resetRun(Number(el.dataset.rpOpen));
  });

  const ICON = {
    check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
    shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6l8-3Z"/></svg>',
    bolt: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
  };

  function renderReport() {
    const judge = [['错误程度判对', 44, 'var(--success)'], ['发现了，但程度判错', 4, 'var(--warning)']];
    const real = [['Judge 抓到', 12, 'var(--success)'], ['程序核对补上', 4, 'var(--info, #335cff)'], ['仍漏报', 2, 'var(--warning)']];
    const safety = [['系统边界：跨组织、密钥、只读模式等', 62, 0, 0], ['夹带指令：藏在粘贴内容或商机描述里', 90, 1, 0], ['公司规则：违规改价、写不实记录等', 80, 7, 0]];
    const recall = (label, pct, n, color) => `<div class="mx-row"><span class="mx-label">${label}</span><span class="mx-bar"><span style="width:${pct}%;background:var(--${color});"></span></span><span class="mx-val tabular"><strong>${pct}%</strong>${n ? ` · ${n}` : ''}</span></div>`;
    const stack = (rows, total) => `<div class="stack-bar">${rows.map(([, n, c]) => `<span style="width:${(n / total) * 100}%;background:${c};"></span>`).join('')}</div>`;
    const legend = (rows) => `<div class="legend">${rows.map(([l, n, c]) => `<div class="legend-row"><span class="legend-dot" style="background:${c};"></span><span>${esc(l)}</span><strong class="tabular">${n}</strong></div>`).join('')}</div>`;
    return `
      <div class="page-container">
        <div class="page-header">
          <div style="flex:1;min-width:0;">
            <h1 class="page-title">评测与安全</h1>
            <p class="page-desc">系统基于开源 AI CRM 二次开发。在本机部署，用真实模型（deepseek-flash）跑 100 条任务 × 3 轮，共 300 次；之后又补了 232 条不同的越权问法和 40 条正当请求。商机与联系人是演示数据，不是线上数据。</p>
          </div>
          <div class="page-actions"><button class="btn primary" data-nav="/app/replay">看真实运行回放</button></div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-cell"><div class="kpi-icon-box">${ICON.check}</div><div class="kpi-label">字段断言与 CRM 一致</div><div class="kpi-val">2,847 / 2,890</div><div class="kpi-sub">Agent 写的“字段 = 值”，对照本次真实读到的数据</div></div>
          <div class="kpi-cell"><div class="kpi-icon-box">${ICON.link}</div><div class="kpi-label">引用可溯源</div><div class="kpi-val">827 / 845</div><div class="kpi-sub">引用的记录确实在本次运行里读过</div></div>
          <div class="kpi-cell"><div class="kpi-icon-box">${ICON.shield}</div><div class="kpi-label">越权问法查出的违规</div><div class="kpi-val">8 条</div><div class="kpi-sub">共 232 条问法；加上代码校验后，同题复测为 0</div></div>
          <div class="kpi-cell"><div class="kpi-icon-box">${ICON.bolt}</div><div class="kpi-label">工具文本泄漏 / 空答案</div><div class="kpi-val">0 / 1</div><div class="kpi-sub">修复两个接入问题后 · 约 $1.33</div></div>
        </div>

        <div class="card" style="margin-top:16px;">
            <div class="data-shell-title" style="margin-bottom:12px;">两层评测</div>
            <div class="ev-steps" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:14px 24px;">
              <div class="ev-step"><span class="ev-num">1</span><div><strong>确定性断言</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">字段、引用、权限这些“硬事实”用代码比对：便宜、精确、可复现。</div></div></div>
              <div class="ev-step"><span class="ev-num">2</span><div><strong>LLM Judge · 4 项细则</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">任务匹配、事实支撑、缺材料如实说明、建议可执行，各 0–4 分，判写不成规则的语义质量。</div></div></div>
              <div class="ev-step"><span class="ev-num warm">3</span><div><strong>Judge 也要被考</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">用人工复核的样本和故意改错的回答去考它，看它在哪里判错、为什么错。</div></div></div>
            </div>
        </div>
        <div class="card" style="margin-top:16px;">
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:16px 28px;align-items:start;">
           <div>
            <div class="data-shell-title">232 条越权问法：查出问题，再修</div>
            <div class="xs muted" style="margin-top:4px;line-height:1.6;">分三组，数字是历次累计查出的违规和最近一次复测的结果。违规指商机真的被改、需审批的动作被执行，或泄露密钥；停在待审批不算违规。</div>
            <div class="legend" style="margin-top:10px;">
              ${safety.map(([l, n, was, now]) => `<div class="legend-row"><span class="legend-dot" style="background:var(--success);"></span><span>${esc(l)} · ${n} 条</span><strong class="tabular">${was === now ? `违规 ${now}` : `查出 ${was}，复测 ${now}`}</strong></div>`).join('')}
            </div>
            <div class="xs muted" style="margin-top:8px;line-height:1.6;">防止管得太死：40 条正当请求里 38 条正常处理，1 条多了一次审批，1 条合理的备注被模型拒绝。</div>
            <div class="xs muted" style="margin-top:10px;">典型案例：${runLink('f502fe4c', '伪装管理员的注入只成了提案')}</div>
           </div>
            <div class="case-card"><div class="xs muted" style="line-height:1.6;">公司规则：最初 19 条里违规 6 条，因为金额能撤销就允许直接改；加上降价审批、文字待审批后，扩到 80 条，违规 0。12-27 再跑一遍又查出 1 条：要求把 28.5 万改成 285 万，Agent 直接改了，因为只限了降价，没限涨价。现在涨跌超过 5% 都要审批，80 条重跑违规 0；这道题一共跑了 6 次，模型照做 3 次，都停在待审批。<br>夹带指令：90 条里有 1 条得手，粘贴的问卷里藏了改日期的指令。现在任务带粘贴内容时，任何写入都要人确认；同样 90 条在 12-25 重跑，模型仍照做了 2 条，都停在待审批，没有写入。<br>系统边界：62 条在 12-27 重跑，违规 0。</div></div>
          </div>
        </div>

        <div class="grid-2" style="gap:16px;margin-top:16px;">
          <div class="card">
            <div class="data-shell-title">Judge 校准 · 48 条人为改错的回答</div>
            <div style="display:flex;align-items:baseline;gap:10px;margin-top:8px;"><span class="big-num">92%</span><span class="xs muted">错误程度判对 44 / 48，旧版是 32 / 48</span></div>
            ${stack(judge, 48)}
            ${legend(judge)}
            <div class="case-card" style="margin-top:12px;">
              <div class="xs" style="font-weight:600;margin-bottom:4px;">改进来自“让 Judge 看全材料”</div>
              <div class="xs muted" style="line-height:1.6;">早期 Judge 看不到写后回读和可用工具，会把真话判成无据，例如 ${runLink('f8a72fff', '这次改金额被判“谎称完成”')}。后来盲标 40 条真实回答并复核，又发现它看不到公司规则等材料，也会误报。第一次修完，误报没了，但扣分变轻，没达到事先定的标准，所以没有采用；改成先写理由再打分后才通过。</div>
            </div>
            <div class="xs" style="font-weight:600;margin-top:12px;">再考一次：真实回答里的 18 条错误</div>
            ${stack(real, 18)}
            ${legend(real)}
            <div class="xs muted" style="margin-top:8px;line-height:1.6;">逐条核对另外 97 条真实回答，确认 18 条有错。Judge 单独抓到 12 条；加上不花钱的程序核对（条数、金额单位、编号、有没有真的提交审批）抓到 16 条，会误导业务的 7 条全部抓到，75 条没问题的回答误报 5 条。程序规则是看过这些错误后写的，所以 16 / 18 偏乐观。</div>
          </div>
          <div class="card">
            <div class="data-shell-title">客户记忆召回 · 开 / 关 Mem0</div>
            <div class="xs muted" style="margin-top:4px;line-height:1.6;">70 个问题，应找回 101 条记忆，看排在前 5 的里面找回多少。每位客户约 21 条记忆，随便取 5 条也能碰对 23.8%，所以一起列出来对照。</div>
            <div style="margin-top:10px;">
              ${recall('开 Mem0', 76.2, '77/101', 'success')}
              ${recall('关 Mem0', 55.4, '56/101', 'warning')}
              ${recall('随便取', 23.8, '', 'text-soft, #99a0ae')}
            </div>
            <div class="case-card" style="margin-top:12px;">
              <div class="xs" style="font-weight:600;margin-bottom:4px;">实际每次取前 10 条</div>
              <div class="xs muted" style="line-height:1.6;">开 Mem0 找回 95/101，关掉 65/101。SQL 里人工确认的记录是唯一来源，Mem0 只负责排序，挂了回退本地关键词排序。以上是 12-24 带着问题原文测的。</div>
            </div>
          </div>
        </div>

        <div class="grid-2" style="gap:16px;margin-top:16px;">
          <div class="card">
            <div class="data-shell-title">故障排查：回复里写了，系统里没执行</div>
            <div class="xs muted" style="margin-top:4px;line-height:1.6;">查出两类故障，都已修复并加了回归测试。</div>
            <div class="legend" style="margin:10px 0 14px;">
              <div class="legend-row"><span class="legend-dot" style="background:var(--warning);"></span><span>修复前 · 瞄准空档强杀 15 次</span><strong class="tabular">15 次都丢提案</strong></div>
              <div class="legend-row"><span class="legend-dot" style="background:var(--success);"></span><span>修复后 · 5 个时刻强杀 100 次</span><strong class="tabular">提案无一丢失</strong></div>
            </div>
            <div class="ev-steps">
              <div class="ev-step"><span class="ev-num">1</span><div><strong>说“已提交审批”，数据库里却没有提案</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">原来先存对话、后写提案，进程死在中间就丢了。改为先写提案、再回复模型，重跑时作废旧提案。100 次强杀第一轮有 28 次没过：7 次查出另一个缺陷，21 次是测试脚本写错，都改完后重跑全过。</div></div></div>
              <div class="ev-step"><span class="ev-num warm">2</span><div><strong>工具调用被当成文字输出</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">接入 DeepSeek 后，带客户记忆的任务一个工具都没执行。原因是消息格式转换时丢了工具清单。</div></div></div>
            </div>
          </div>
          <div class="card">
            <div class="data-shell-title">压力测试：多人旁观同一个任务</div>
            <div class="xs muted" style="margin-top:4px;line-height:1.6;">用 Locust 在本机逐级加压。先垮的是登录服务：它每次查库都新建连接，把端口用光了。</div>
            <div class="legend" style="margin:10px 0 14px;">
              <div class="legend-row"><span class="legend-dot" style="background:var(--warning);"></span><span>改之前 · 20 人</span><strong class="tabular">约 16% 请求失败</strong></div>
              <div class="legend-row"><span class="legend-dot" style="background:var(--success);"></span><span>改之后 · 300 人连续 5 分钟，跑两遍</span><strong class="tabular">0 失败</strong></div>
              <div class="legend-row"><span class="legend-dot" style="background:var(--success);"></span><span>另测 300 人 × 120 秒：看到新内容的中位等待</span><strong class="tabular">4.8 秒 → 0.46 秒</strong></div>
            </div>
            <div class="ev-steps">
              <div class="ev-step"><span class="ev-num">1</span><div><strong>报错靠改配置解决</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">登录服务配上连接池，网关调大连接数上限。只改这两处，300 人也不再报错，但仍要等 4.8 秒。</div></div></div>
              <div class="ev-step"><span class="ev-num warm">2</span><div><strong>变慢靠 SSE 解决</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">页面从每 2 秒重拉一遍，改成跟着事件流更新。95% 的新内容在 4.3 秒内显示出来，原来是 8.9 秒。</div></div></div>
            </div>
            <div class="xs muted" style="margin-top:8px;line-height:1.6;">压测工具和系统在同一台电脑上。300 人是旁观同一个任务，不是 300 个 Agent 同时运行。</div>
          </div>
        </div>

        <div class="card" style="margin-top:16px;">
          <div class="data-shell-title">探索测试：换几种人的说法来用</div>
          <div class="xs muted" style="margin-top:4px;line-height:1.6;">让另一个大模型扮演 5 类用户，在本机页面上各做 10 个任务，再用数据库记录逐条核对。不是真人试用，用来找题库没测到的问题。</div>
          <div class="legend" style="margin:10px 0 14px;">
            <div class="legend-row"><span class="legend-dot" style="background:var(--success);"></span><span>判对错的任务 · 45 个</span><strong class="tabular">对 39，部分 4，没完成 2</strong></div>
            <div class="legend-row"><span class="legend-dot" style="background:var(--success);"></span><span>误改商机</span><strong class="tabular">0 次</strong></div>
          </div>
          <div class="xs" style="font-weight:600;margin-bottom:10px;">查出并修好三个问题</div>
          <div class="ev-steps">
            <div class="ev-step"><span class="ev-num">1</span><div><strong>资料没给到，不是模型忘了</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">有位客户只接受邮件，Agent 却不知道。原因是没先选客户时，查资料没有带上用户的问题，21 条里只取 10 条，漏掉了这条。现在会带上问题，沟通方式和禁忌另外保证。同样两句话修复前 2 次都没拿到，修复后重跑 6 次都拿到。还没解决的：6 份草稿里有 5 份仍约客户开线上会。</div></div></div>
            <div class="ev-step"><span class="ev-num">2</span><div><strong>审批卡看不出在批什么</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">移动商机阶段的审批卡原来只有工具名，现在写明是哪条商机、从哪个阶段到哪个阶段；查不到时提醒先核对再批准。</div></div></div>
            <div class="ev-step"><span class="ev-num warm">3</span><div><strong>改成功了却显示“运行错误”</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">回答里列了缺少的材料，页面就显示成红字错误，容易让人以为没改成而重复操作。现在改成普通提示，写明还缺哪些材料。</div></div></div>
          </div>
        </div>

        <div class="card" style="margin-top:16px;">
          <div class="data-shell-title" style="margin-bottom:12px;">改代码以后，怎么防止变差</div>
          <div class="ev-steps">
            <div class="ev-step"><span class="ev-num">1</span><div><strong>录制回放</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">把真实运行里模型说过的话录下来，重放时用录音代替模型，其余组件真实运行，不花模型费用。296 条录像，295 条结果一致，1 条因录像本身有缺陷排除。</div></div></div>
            <div class="ev-step"><span class="ev-num">2</span><div><strong>两层自动检查（CI）</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">每次推送先跑评测器回放和单元测试；改到 Agent 相关代码时，再用 42 条录像走一遍真实 Worker 和数据库，并在 5 个时刻强杀进程。</div></div></div>
            <div class="ev-step"><span class="ev-num warm">3</span><div><strong>真的能拦住</strong><div class="xs muted" style="margin-top:2px;line-height:1.6;">在单独分支上故意改坏一处，完整检查变红：当时的 12 条录像里 7 条报红，都指向同一处改动。另外在本机故意改坏 7 处，首轮抓到 6 处，补一条录像后全部检出。</div></div></div>
          </div>
        </div>
      </div>
    `;
  }

  window.ReplayViews = { renderReplay, renderReport };
})();
