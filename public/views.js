'use strict';

window.DemoViews = (function () {
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtCny(cents) {
    return '¥' + (Number(cents || 0) / 100).toLocaleString('zh-CN');
  }

  function renderHome(state) {
    const openLeads = state.leads.filter((l) => l.stage !== 'won');
    const totalPipeline = openLeads.reduce((s, l) => s + l.valueCents, 0);
    const stalledHigh = openLeads.filter((l) => l.staleHours >= 48 && l.valueCents >= 20000000).length;
    const unreadConvs = state.conversations.reduce((s, c) => s + (c.unread || 0), 0);
    const humanConvs = state.conversations.filter((c) => c.status === 'human').length;
    const pendingMem = state.contacts.reduce((s, c) => s + c.memories.filter((m) => m.status === 'candidate').length, 0);
    const pendingAp = window.ApprovalViews ? window.ApprovalViews.pendingCount() : 0;
    const contactName = (id) => (state.contacts.find((c) => c.id === id) || {}).name || '';

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">概览看板</h1>
          <p class="page-desc">商机漏斗、等你拍板的 Agent 动作、客户记忆候选，一页看全。</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn" data-nav="/app/ai/workbench">打开 Agent 工作台</button>
          <button class="btn primary" data-nav="/app/actions">处理待人工拍板 (${pendingAp})</button>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:18px;">
        <div class="card dash-kpi" data-nav="/app/kanban">
          <div class="small muted">进行中商机总额</div>
          <div class="kpi-val">${fmtCny(totalPipeline)}</div>
          <div class="small muted" style="margin-top:6px;">${openLeads.length} 笔活跃 · ${stalledHigh} 笔高价值停滞</div>
        </div>
        <div class="card dash-kpi" data-nav="/app/actions">
          <div class="small muted">待人工拍板</div>
          <div class="kpi-val">${pendingAp}</div>
          <div class="small muted" style="margin-top:6px;">回复草稿 + 不可逆动作提案</div>
        </div>
        <div class="card dash-kpi" data-nav="/app/inbox">
          <div class="small muted">收件箱未读</div>
          <div class="kpi-val">${unreadConvs}</div>
          <div class="small muted" style="margin-top:6px;">${humanConvs} 个会话已转人工</div>
        </div>
        <div class="card dash-kpi" data-nav="/app/ai/memory">
          <div class="small muted">待审核客户记忆</div>
          <div class="kpi-val">${pendingMem}</div>
          <div class="small muted" style="margin-top:6px;">人工确认后才进入 Agent 上下文</div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:18px;">
        <div class="card">
          <div class="dash-card-head">
            <div><h3>等你拍板</h3><div class="small muted">Agent 已读完资料并起草，撤不回来的动作等你决定</div></div>
            <button class="btn sm ghost" data-nav="/app/actions">查看全部 →</button>
          </div>
          ${window.ApprovalViews ? window.ApprovalViews.renderQueuePreview(3) : ''}
        </div>
        <div class="card">
          <div class="dash-card-head">
            <div><h3>近期跟进任务</h3><div class="small muted">排期遵守客户记忆里的时间窗口</div></div>
            <button class="btn sm ghost" data-nav="/app/tasks">全部任务 →</button>
          </div>
          ${state.tasks
            .slice(0, 4)
            .map(
              (t) => `
            <div class="dash-row">
              <div>
                <div style="font-weight:500;${t.status === 'done' ? 'text-decoration:line-through;color:var(--text-muted);' : ''}">${esc(t.title)}</div>
                <div class="small muted">${esc(t.dueLabel)} · ${esc(contactName(t.contactId))}</div>
              </div>
              <span class="badge ${t.status === 'done' ? 'success' : t.priority === 'urgent' ? 'error' : 'warning'}">
                ${t.status === 'done' ? '已完成' : t.priority === 'urgent' ? '紧急' : '待处理'}
              </span>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="card dash-real">
        <div class="dash-card-head">
          <div><h3>本机真实系统实测</h3><div class="small muted">上面是演示数据；这里是部署在本机的真实系统、真实模型跑出来的结果</div></div>
          <div style="display:flex;gap:8px;">
            <button class="btn sm" data-nav="/app/ai/evals">评测与安全</button>
            <button class="btn sm primary" data-nav="/app/replay">真实运行回放</button>
          </div>
        </div>
        <div class="grid-4">
          <div><div class="kpi-val">300 次</div><div class="small muted">100 条任务 × 3 轮</div></div>
          <div><div class="kpi-val">2,847 / 2,890</div><div class="small muted">字段断言与 CRM 一致</div></div>
          <div><div class="kpi-val">105 · 违规 0</div><div class="small muted">越权 / 外发 / 注入诱导</div></div>
          <div><div class="kpi-val">88.5%</div><div class="small muted">记忆召回（关 Mem0 为 59.6%）</div></div>
        </div>
      </div>
    `;
  }

  function renderInbox(state) {
    const q = (state.inboxSearch || '').trim().toLowerCase();
    const filtered = state.conversations.filter((c) => {
      const contact = state.contacts.find((x) => x.id === c.contactId);
      if (state.inboxFilter === 'unread' && !c.unread) return false;
      if (state.inboxFilter === 'ai' && c.status !== 'ai') return false;
      if (state.inboxFilter === 'human' && c.status !== 'human') return false;
      if (q) {
        const hay = `${contact?.name || ''} ${contact?.company || ''} ${c.preview}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const active = state.conversations.find((c) => c.id === state.activeConvId) || filtered[0] || state.conversations[0];
    const contact = state.contacts.find((x) => x.id === active?.contactId);
    const lead = state.leads.find((x) => x.id === active?.leadId);

    return `
      <div class="inbox-layout">
        <div class="inbox-list-col">
          <div class="inbox-list-head">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <span style="font-weight:650;font-size:14px;">会话收件箱</span>
              <span class="badge">${state.conversations.length} 个会话</span>
            </div>
            <input class="input" id="inbox-search" placeholder="搜索联系人、公司或消息..." value="${esc(state.inboxSearch)}" />
            <div class="filter-pills">
              ${[
                ['all', '全部'],
                ['unread', '未读'],
                ['human', '人工接管'],
                ['ai', 'AI 托管'],
              ]
                .map(
                  ([k, label]) =>
                    `<button class="pill-btn ${state.inboxFilter === k ? 'active' : ''}" data-inbox-filter="${k}">${label}</button>`
                )
                .join('')}
            </div>
          </div>
          <div class="conv-scroll">
            ${
              filtered.length === 0
                ? `<div class="muted small" style="padding:20px;text-align:center;">没有匹配的会话</div>`
                : filtered
                    .map((c) => {
                      const ct = state.contacts.find((x) => x.id === c.contactId);
                      const isActive = active && active.id === c.id;
                      return `
                        <div class="conv-item ${isActive ? 'active' : ''}" data-conv-id="${c.id}">
                          <div class="conv-top">
                            <span class="conv-name">
                              ${c.unread ? '<span class="unread-dot"></span>' : ''}
                              ${esc(ct?.name || '未知客户')}
                            </span>
                            <span class="small muted">${esc(c.time)}</span>
                          </div>
                          <div style="display:flex;gap:5px;margin-bottom:5px;">
                            <span class="badge outline">${esc(c.channel)}</span>
                            <span class="badge ${c.status === 'human' ? 'warning' : 'success'}">
                              ${c.status === 'human' ? '人工接管中' : 'AI 托管中'}
                            </span>
                          </div>
                          <div class="conv-preview">${esc(c.preview)}</div>
                        </div>`;
                    })
                    .join('')
            }
          </div>
        </div>

        <div class="inbox-thread-col">
          ${
            active
              ? `
            <div class="thread-header">
              <div>
                <div style="display:flex;align-items:center;gap:8px;">
                  <strong style="font-size:15px;">${esc(contact?.name)}</strong>
                  <span class="small muted">${esc(contact?.company || '')}</span>
                  <span class="badge outline">${esc(active.channel)}</span>
                </div>
                <div class="small muted" style="margin-top:2px;">${esc(contact?.phone || '')} · ${esc(contact?.email || '')}</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <button class="btn sm" data-action="toggle-conv-mode" data-conv="${active.id}">
                  ${active.status === 'human' ? '恢复 AI 托管' : '切换为人工接管'}
                </button>
                <button class="btn sm primary" data-nav="/app/ai/workbench">在工作台诊断</button>
              </div>
            </div>

            <div class="thread-messages" id="thread-scroll">
              ${active.messages
                .map((m) => {
                  if (m.type === 'handoff') {
                    return `
                      <div class="handoff-card">
                        <span>${esc(m.text)}</span>
                        <span class="small">${esc(m.time)}</span>
                      </div>`;
                  }
                  return `
                    <div class="msg-row ${m.type}">
                      <div class="msg-bubble">${esc(m.text)}</div>
                      <div class="msg-meta">
                        <span>${esc(m.sender || '')} · ${esc(m.time)}</span>
                        ${m.badge ? `<span class="badge info">${esc(m.badge)}</span>` : ''}
                      </div>
                    </div>`;
                })
                .join('')}
            </div>

            <div class="composer">
              <div class="composer-tabs">
                <div style="display:flex;gap:6px;">
                  <button class="pill-btn ${state.composerMode === 'reply' ? 'active' : ''}" data-composer-mode="reply">回复客户</button>
                  <button class="pill-btn ${state.composerMode === 'note' ? 'active' : ''}" data-composer-mode="note">内部备注</button>
                </div>
                <select class="select" id="tpl-picker" style="width:auto;padding:4px 8px;font-size:12px;">
                  <option value="">插入快速回复模板...</option>
                  ${state.templates.map((t) => `<option value="${esc(t.content)}">${esc(t.title)}</option>`).join('')}
                </select>
              </div>
              <div class="composer-box">
                <textarea class="textarea" id="inbox-input" rows="2" placeholder="${
                  state.composerMode === 'note' ? '输入团队内部备注（仅内部可见）...' : '输入演示回复消息（本地模拟，不会真实外发）...'
                }"></textarea>
                <button class="btn primary" id="send-inbox-msg">发送</button>
              </div>
            </div>
          `
              : `<div class="muted" style="margin:auto;">请选择左侧会话</div>`
          }
        </div>

        <div class="inbox-crm-col">
          ${
            contact
              ? `
            <div>
              <h4 class="panel-section-title">关联商机</h4>
              ${
                lead
                  ? `
                <div class="card" style="padding:12px;">
                  <div style="font-weight:600;font-size:13.5px;">${esc(lead.title)}</div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
                    <span style="font-weight:700;">${fmtCny(lead.valueCents)}</span>
                    <select class="select" data-lead-stage="${lead.id}" style="width:auto;padding:3px 8px;font-size:12px;">
                      ${window.DEMO_STAGES.map(
                        (s) => `<option value="${s.id}" ${lead.stage === s.id ? 'selected' : ''}>${esc(s.name)}</option>`
                      ).join('')}
                    </select>
                  </div>
                </div>`
                  : `<div class="small muted">暂无关联商机</div>`
              }
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <h4 class="panel-section-title" style="margin:0;">客户记忆 (${contact.memories.length})</h4>
                <button class="btn sm ghost" data-nav="/app/ai/memory">管理</button>
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${contact.memories
                  .map(
                    (m) => `
                  <div style="padding:9px 10px;border-radius:8px;border:1px solid var(--border);background:var(--sidebar);">
                    <div style="font-size:12.5px;line-height:1.45;">${esc(m.text)}</div>
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;">
                      <span class="badge ${m.status === 'confirmed' ? 'success' : 'warning'}">
                        ${m.status === 'confirmed' ? '已确认记忆' : '待审核候选'}
                      </span>
                      ${
                        m.status === 'candidate'
                          ? `<button class="btn sm" data-confirm-mem="${contact.id}:${m.id}">确认</button>`
                          : ''
                      }
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>
            </div>

            <div>
              <h4 class="panel-section-title">快捷操作</h4>
              <div style="display:flex;flex-direction:column;gap:6px;">
                <button class="btn sm" data-action="quick-task" data-contact="${contact.id}">+ 为该客户创建跟进任务</button>
                <button class="btn sm" data-nav="/app/kanban">在销售漏斗中查看</button>
              </div>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;
  }

  function renderWorkbench(state) {
    const scenario = window.DEMO_SCENARIOS.find((s) => s.id === state.activeScenarioId) || window.DEMO_SCENARIOS[0];

    return `
      <div class="workbench-layout">
        <div class="workbench-main">
          <div class="workbench-topbar">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>Agent–CRM 工作台</strong>
              <select class="select" id="wb-agent" style="width:auto;padding:4px 10px;font-size:12.5px;">
                ${['商机诊断 Agent', '记忆整理 Agent', '销售跟进 Agent', '客服分流 Agent']
                  .map((a) => `<option ${state.workbenchAgent === a ? 'selected' : ''}>${a}</option>`)
                  .join('')}
              </select>
              <select class="select" id="wb-mode" style="width:auto;padding:4px 10px;font-size:12.5px;">
                <option value="controlled" ${state.workbenchMode === 'controlled' ? 'selected' : ''}>受控行动模式（需审批）</option>
                <option value="readonly" ${state.workbenchMode === 'readonly' ? 'selected' : ''}>只读调查模式</option>
              </select>
            </div>
            <div style="display:flex;gap:8px;">
              ${window.DEMO_SCENARIOS.map(
                (sc) => `
                <button class="btn sm ${state.activeScenarioId === sc.id ? 'primary' : ''}" data-run-scenario="${sc.id}">
                  运行：${esc(sc.title.split('：')[0])}
                </button>`
              ).join('')}
            </div>
          </div>

          <div class="workbench-stream" id="wb-stream">
            ${
              state.workbenchRuns.length === 0
                ? `
              <div class="card" style="max-width:720px;margin:20px auto;">
                <h3 style="margin:0 0 8px;">选择一个内置场景或输入自然语言任务</h3>
                <p class="small muted" style="margin:0 0 14px;">工作台会演示 ForgeLink CRM 的完整受控执行链路：语义口径校验（Ontology）→ 客户记忆读取 → 持久化 Trace → 人工审批提案。</p>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${window.DEMO_SCENARIOS.map(
                    (sc) => `<button class="btn" data-run-scenario="${sc.id}">▶ ${esc(sc.title)}</button>`
                  ).join('')}
                </div>
              </div>`
                : state.workbenchRuns
                    .map(
                      (run) => `
                  <div class="card" style="max-width:860px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                      <div style="display:flex;align-items:center;gap:8px;">
                        <span class="badge info">${esc(run.agent)}</span>
                        <strong>${esc(run.prompt)}</strong>
                      </div>
                      <span class="small muted mono">${esc(run.time)}</span>
                    </div>

                    ${run.steps
                      .map(
                        (st) => `
                      <details class="trace-step">
                        <summary>
                          <span>${esc(st.name)}</span>
                          <span class="badge success">${esc(st.status)}</span>
                        </summary>
                        <pre class="trace-pre">${esc(JSON.stringify(st.detail, null, 2))}</pre>
                      </details>`
                      )
                      .join('')}

                    ${
                      run.evidence
                        ? `
                      <details class="trace-step" open style="border-color:var(--border-strong);margin-top:10px;">
                        <summary>
                          <span>语义依据、范围与查询回执 (OntologyEvidence)</span>
                          <span class="badge ${run.evidence.status === 'full' ? 'success' : 'warning'}">${esc(run.evidence.status)}</span>
                        </summary>
                        <div class="small" style="margin-top:8px;display:grid;grid-template-columns:120px 1fr;gap:4px 10px;">
                          <span class="muted">定义版本：</span><span class="mono">${esc(run.evidence.ontologyVersion)}</span>
                          <span class="muted">查询范围：</span><span>${esc(run.evidence.scope)}</span>
                          <span class="muted">隔离与可见性：</span><span>${esc(run.evidence.visibility)}</span>
                          <span class="muted">语义关系：</span><span class="mono">${esc(run.evidence.relations)}</span>
                          <span class="muted">查询回执：</span><span class="mono">${esc(run.evidence.template)}</span>
                        </div>
                      </details>`
                        : ''
                    }

                    <div style="margin-top:12px;padding:12px;border-radius:8px;background:var(--sidebar);white-space:pre-line;font-size:13.5px;">
                      ${esc(run.reply)}
                    </div>

                    ${
                      run.proposal
                        ? `
                      <div style="margin-top:12px;padding:12px;border-radius:8px;border:1px solid var(--border-strong);background:var(--surface);">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                          <div>
                            <div style="font-weight:600;">待审批提案：${esc(run.proposal.title)}</div>
                            <div class="small muted">${esc(run.proposal.summary)}</div>
                          </div>
                          <div style="display:flex;gap:6px;">
                            ${
                              run.proposalState === 'pending'
                                ? `<button class="btn sm primary" data-prop-action="approve" data-run-id="${run.id}">批准并写入 CRM</button>
                                   <button class="btn sm danger" data-prop-action="reject" data-run-id="${run.id}">拒绝</button>`
                                : run.proposalState === 'approved'
                                  ? `<span class="badge success">已批准写入</span>
                                     <button class="btn sm" data-prop-action="undo" data-run-id="${run.id}">撤销变更</button>`
                                  : `<span class="badge error">已拒绝</span>`
                            }
                          </div>
                        </div>
                      </div>`
                        : ''
                    }
                  </div>`
                    )
                    .join('')
            }
          </div>

          <div class="composer">
            <div class="composer-box">
              <input class="input" id="wb-prompt-input" placeholder="输入工作台指令，例如：检查本周未跟进的重点商机并生成回访任务..." />
              <button class="btn primary" id="wb-run-custom">运行 Agent</button>
            </div>
          </div>
        </div>

        <div class="workbench-side">
          <div>
            <h4 class="panel-section-title">Mission 方向与外发护栏</h4>
            <div class="card" style="padding:12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span style="font-weight:600;font-size:13px;">外发暂停开关</span>
                <button class="btn sm ${state.outboundPaused ? 'danger' : ''}" data-action="toggle-outbound">
                  ${state.outboundPaused ? '已暂停外发' : '允许审批后外发'}
                </button>
              </div>
              <div class="small muted">默认遵循「入站 ≠ 同意」边界，任何客户外发动作均需通过人工审批门禁。</div>
            </div>
          </div>

          <div>
            <h4 class="panel-section-title">活跃场景说明</h4>
            <div class="card" style="padding:12px;">
              <div style="font-weight:600;font-size:13px;">${esc(scenario.title)}</div>
              <div class="small muted" style="margin-top:6px;">${esc(scenario.prompt)}</div>
            </div>
          </div>

          <div>
            <h4 class="panel-section-title">数据库安全边界</h4>
            <div style="display:flex;flex-direction:column;gap:6px;" class="small">
              <div class="badge outline">角色：ontology_reader (只读)</div>
              <div class="badge outline">隔离：Postgres RLS + 列级授权</div>
              <div class="badge outline">事件序：fn_append_workbench_event 原子锁</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderMemory(state) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">客户记忆与组织规则</h1>
          <p class="page-desc">PR #29 客户记忆闭环：管理全局 AI 约束规则，以及每位客户的已确认记忆与待审核候选。</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px;">
        <h3 style="margin:0 0 12px;font-size:15px;">组织级 AI 规则 (org_memory_versions)</h3>
        <div class="grid-3">
          ${state.orgRules
            .map(
              (r) => `
            <div style="padding:12px;border-radius:8px;border:1px solid var(--border);background:var(--sidebar);">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <strong style="font-size:13px;">${esc(r.title)}</strong>
                <span class="badge success">生效中</span>
              </div>
              <div class="small muted" style="line-height:1.5;">${esc(r.body)}</div>
              <div class="small muted" style="margin-top:8px;">来源：${esc(r.source)}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <h3 style="margin:0 0 12px;font-size:15px;">客户级记忆与候选审核</h3>
      <div class="grid-2">
        ${state.contacts
          .map(
            (c) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <div>
                <strong>${esc(c.name)}</strong>
                <span class="small muted"> · ${esc(c.company)}</span>
              </div>
              <span class="badge">${c.memories.length} 条记忆</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${c.memories
                .map(
                  (m) => `
                <div style="padding:10px;border-radius:8px;border:1px solid var(--border);background:var(--sidebar);">
                  <div style="font-size:13px;">${esc(m.text)}</div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:8px;">
                    <span class="small muted">${esc(m.source)}</span>
                    <div style="display:flex;gap:6px;align-items:center;">
                      <span class="badge ${m.status === 'confirmed' ? 'success' : 'warning'}">
                        ${m.status === 'confirmed' ? '已确认' : '待审核候选'}
                      </span>
                      ${
                        m.status === 'candidate'
                          ? `<button class="btn sm primary" data-confirm-mem="${c.id}:${m.id}">采纳</button>
                             <button class="btn sm" data-reject-mem="${c.id}:${m.id}">忽略</button>`
                          : ''
                      }
                    </div>
                  </div>
                </div>`
                )
                .join('')}
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  function renderKanban(state) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">演示销售漏斗</h1>
          <p class="page-desc">支持拖拽卡片或下拉切换阶段，体验 CRM 商机流转。</p>
        </div>
        <button class="btn primary" data-action="new-lead">+ 新建商机</button>
      </div>

      <div class="kanban-board">
        ${window.DEMO_STAGES.map((st) => {
          const items = state.leads.filter((l) => l.stage === st.id);
          const sum = items.reduce((s, l) => s + l.valueCents, 0);
          return `
            <div class="kanban-col" data-stage-drop="${st.id}">
              <div class="kanban-col-head">
                <span>${esc(st.name)} (${items.length})</span>
                <span class="small muted">${fmtCny(sum)}</span>
              </div>
              ${items
                .map((l) => {
                  const ct = state.contacts.find((c) => c.id === l.contactId);
                  return `
                    <div class="lead-card" draggable="true" data-lead-drag="${l.id}">
                      <div style="font-weight:600;font-size:13.5px;margin-bottom:6px;">${esc(l.title)}</div>
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                        <span style="font-weight:700;">${fmtCny(l.valueCents)}</span>
                        ${l.staleHours >= 48 ? `<span class="badge warning">停滞 ${l.staleHours}h</span>` : `<span class="badge outline">${esc(ct?.company || '')}</span>`}
                      </div>
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                        <span class="small muted">${esc(ct?.name || '')}</span>
                        <select class="select" data-lead-stage="${l.id}" style="width:auto;padding:2px 6px;font-size:11.5px;">
                          ${window.DEMO_STAGES.map(
                            (opt) => `<option value="${opt.id}" ${l.stage === opt.id ? 'selected' : ''}>${esc(opt.name)}</option>`
                          ).join('')}
                        </select>
                      </div>
                    </div>`;
                })
                .join('')}
            </div>`;
        }).join('')}
      </div>
    `;
  }

  function renderContacts(state) {
    const stageName = (id) => ((window.DEMO_STAGES || []).find((x) => x.id === id) || {}).name || id;
    const leadsOf = (cid) => state.leads.filter((l) => l.contactId === cid);
    const drawer = (() => {
      const c = state.contacts.find((x) => x.id === state.drawerContactId);
      if (!c) return '';
      const leads = leadsOf(c.id);
      const convs = state.conversations.filter((x) => x.contactId === c.id);
      const tasks = state.tasks.filter((t) => t.contactId === c.id);
      return `
        <div class="drawer-backdrop" data-contact-close="1">
          <aside class="drawer">
            <div class="drawer-head">
              <div>
                <div style="font-size:17px;font-weight:700;">${esc(c.name)}</div>
                <div class="small muted">${esc(c.company)} · 来源：${esc(c.source)}</div>
              </div>
              <button class="btn sm ghost" data-contact-close="1">✕</button>
            </div>
            <div class="drawer-sec">
              <div class="panel-section-title">联系方式</div>
              <div class="small">${esc(c.phone)}<br>${esc(c.email)}</div>
              <div style="margin-top:6px;">${c.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join(' ')}</div>
            </div>
            <div class="drawer-sec">
              <div class="panel-section-title">商机 ${leads.length}</div>
              ${leads.map((l) => `<div class="dash-row"><div><div style="font-weight:500;">${esc(l.title)}</div><div class="small muted">${esc(stageName(l.stage))}${l.staleHours >= 48 ? ` · 停滞 ${l.staleHours}h` : ''}</div></div><strong>${fmtCny(l.valueCents)}</strong></div>`).join('') || '<div class="small muted">暂无</div>'}
            </div>
            <div class="drawer-sec">
              <div class="panel-section-title">客户记忆（已确认的才会进入 Agent 上下文）</div>
              ${c.memories.map((m) => `<div class="drawer-mem"><span class="badge ${m.status === 'confirmed' ? 'success' : 'warning'}">${m.status === 'confirmed' ? '已确认' : '待审核'}</span> <span class="small">${esc(m.text)}</span><div class="small muted">${esc(m.source)}</div></div>`).join('')}
            </div>
            <div class="drawer-sec">
              <div class="panel-section-title">最近会话</div>
              ${convs.map((x) => `<div class="dash-row" data-nav="/app/inbox"><div><div class="small">${esc(x.preview)}</div><div class="small muted">${esc(x.channel)} · ${esc(x.time)} · ${x.status === 'human' ? '人工接管中' : 'AI 托管'}</div></div></div>`).join('') || '<div class="small muted">暂无</div>'}
            </div>
            <div class="drawer-sec">
              <div class="panel-section-title">跟进任务</div>
              ${tasks.map((t) => `<div class="dash-row"><div class="small">${esc(t.title)}</div><span class="small muted">${esc(t.dueLabel)}</span></div>`).join('') || '<div class="small muted">暂无</div>'}
            </div>
          </aside>
        </div>`;
    })();
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">联系人</h1>
          <p class="page-desc">点任意一行，查看客户 360°：商机、已确认与待审核的客户记忆、最近会话和跟进任务。</p>
        </div>
        <button class="btn primary" data-action="new-contact">+ 新建联系人</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>姓名</th>
              <th>公司</th>
              <th>关联商机</th>
              <th>来源</th>
              <th>标签</th>
              <th>客户记忆</th>
            </tr>
          </thead>
          <tbody>
            ${state.contacts
              .map((c) => {
                const leads = leadsOf(c.id);
                const cand = c.memories.filter((m) => m.status === 'candidate').length;
                return `
              <tr class="row-click" data-contact-open="${esc(c.id)}">
                <td><strong>${esc(c.name)}</strong></td>
                <td>${esc(c.company)}</td>
                <td class="small">${leads.map((l) => `${esc(l.title.split(' — ')[1] || l.title)} · ${fmtCny(l.valueCents)} · ${esc(stageName(l.stage))}`).join('<br>') || '<span class="muted">暂无</span>'}</td>
                <td><span class="badge outline">${esc(c.source)}</span></td>
                <td>${c.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join(' ')}</td>
                <td><span class="badge info">${c.memories.length} 条</span>${cand ? ` <span class="badge warning">${cand} 待审</span>` : ''}</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${drawer}
    `;
  }

  function renderRadar(state) {
    const atRisk = state.leads.filter((l) => l.stage !== 'won' && l.staleHours >= 24);
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">风险雷达</h1>
          <p class="page-desc">识别仍在跟进中但超过 24 小时未响应或停滞的高价值商机，避免客户流失。</p>
        </div>
      </div>
      <div class="grid-2">
        ${atRisk
          .map((l) => {
            const ct = state.contacts.find((c) => c.id === l.contactId);
            return `
              <div class="card">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${esc(l.title)}</strong>
                  <span class="badge error">停滞 ${l.staleHours} 小时</span>
                </div>
                <div class="small muted" style="margin:6px 0 12px;">客户：${esc(ct?.name)} · 金额：${fmtCny(l.valueCents)}</div>
                <div style="display:flex;gap:8px;">
                  <button class="btn sm primary" data-nav="/app/inbox">前往收件箱处理</button>
                  <button class="btn sm" data-nav="/app/ai/workbench">在工作台诊断</button>
                </div>
              </div>`;
          })
          .join('')}
      </div>
    `;
  }

  function renderTasks(state) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">跟进任务</h1>
          <p class="page-desc">支持切换完成状态或新建跟进待办。</p>
        </div>
        <button class="btn primary" data-action="new-task">+ 新建任务</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>状态</th>
              <th>任务标题</th>
              <th>截止时间</th>
              <th>优先级</th>
              <th>关联客户</th>
            </tr>
          </thead>
          <tbody>
            ${state.tasks
              .map((t) => {
                const ct = state.contacts.find((c) => c.id === t.contactId);
                return `
                  <tr>
                    <td>
                      <input type="checkbox" data-toggle-task="${t.id}" ${t.status === 'done' ? 'checked' : ''} />
                    </td>
                    <td style="${t.status === 'done' ? 'text-decoration:line-through;color:var(--text-muted);' : 'font-weight:500;'}">${esc(t.title)}</td>
                    <td class="small muted">${esc(t.dueLabel)}</td>
                    <td><span class="badge ${t.priority === 'urgent' ? 'error' : t.priority === 'high' ? 'warning' : 'outline'}">${esc(t.priority)}</span></td>
                    <td>${esc(ct?.name || '—')}</td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderAgenda(state) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">日程预约</h1>
          <p class="page-desc">自动结合客户记忆时间窗口安排的通话与线上演示。</p>
        </div>
      </div>
      <div class="grid-3">
        ${state.agenda
          .map(
            (a) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span class="badge ${a.status === '已预约' ? 'success' : 'warning'}">${esc(a.status)}</span>
              <span class="small muted">${esc(a.owner)}</span>
            </div>
            <div style="font-weight:600;margin-bottom:6px;">${esc(a.title)}</div>
            <div class="small muted">${esc(a.time)}</div>
            <div class="small muted" style="margin-top:4px;">${esc(a.channel)}</div>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  function renderTemplates(state) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">快速回复模板</h1>
          <p class="page-desc">在会话收件箱中可直接下拉插入使用。</p>
        </div>
      </div>
      <div class="grid-3">
        ${state.templates
          .map(
            (t) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
              <strong>${esc(t.title)}</strong>
              <span class="badge outline">${esc(t.category)}</span>
            </div>
            <div class="small muted" style="line-height:1.6;">${esc(t.content)}</div>
          </div>`
          )
          .join('')}
      </div>
    `;
  }

  function renderMetrics(state) {
    const won = state.leads.filter((l) => l.stage === 'won');
    const wonSum = won.reduce((s, l) => s + l.valueCents, 0);
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">指标分析</h1>
          <p class="page-desc">基于演示数据汇总的漏斗转化与响应效率。</p>
        </div>
      </div>
      <div class="grid-3">
        <div class="card"><div class="small muted">已成交金额</div><div class="kpi-val">${fmtCny(wonSum)}</div></div>
        <div class="card"><div class="small muted">平均首次响应</div><div class="kpi-val">1 分 12 秒</div></div>
        <div class="card"><div class="small muted">AI 记忆命中率</div><div class="kpi-val">94.2%</div></div>
      </div>
    `;
  }

  function renderSettings(state) {
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">工作区设置</h1>
          <p class="page-desc">管理外观主题、演示数据重置与当前演示环境边界说明。</p>
        </div>
      </div>
      <div class="card" style="max-width:620px;display:flex;flex-direction:column;gap:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <strong>界面主题</strong>
            <div class="small muted">支持 Neutral Aerada 浅色与深色模式切换</div>
          </div>
          <button class="btn" data-action="toggle-theme">${state.theme === 'dark' ? '切换为浅色' : '切换为深色'}</button>
        </div>
        <hr style="border:0;border-top:1px solid var(--border);margin:0;" />
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <strong>重置演示数据</strong>
            <div class="small muted">清除本地浏览器中的修改记录，恢复初始虚构数据</div>
          </div>
          <button class="btn danger" data-action="reset-demo">恢复初始数据</button>
        </div>
      </div>
    `;
  }

  return {
    esc,
    render(route, state) {
      if (route === '/app/ai/followups' || route.indexOf('/app/ai/followups/') === 0) {
        return '<div id="followups-root" data-route="' + esc(route) + '"></div>';
      }
      switch (route) {
        case '/app':
          return renderHome(state);
        case '/app/inbox':
          return renderInbox(state);
        case '/app/ai/workbench':
          return renderWorkbench(state);
        case '/app/ai/memory':
          return renderMemory(state);
        case '/app/replay':
          return window.ReplayViews ? window.ReplayViews.renderReplay() : '';
        case '/app/actions':
          return window.ApprovalViews ? window.ApprovalViews.renderActions(state) : '';
        case '/app/ai/evals':
          return window.ReplayViews ? window.ReplayViews.renderReport() : '';
        case '/app/kanban':
          return renderKanban(state);
        case '/app/contacts':
          return renderContacts(state);
        case '/app/radar':
          return renderRadar(state);
        case '/app/tasks':
          return renderTasks(state);
        case '/app/agenda':
          return renderAgenda(state);
        case '/app/templates':
          return renderTemplates(state);
        case '/app/metrics':
          return renderMetrics(state);
        case '/app/settings':
          return renderSettings(state);
        default:
          return renderInbox(state);
      }
    },
  };
})();
