"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { StudioActions, StudioState } from "../../lib/agent-client/studio-types";
import type { Artifact, Asset, CreateRunInput, ReferenceInput } from "../../lib/agent-client/types";
import styles from "./StudioView.module.css";

type Props = { state: StudioState; actions: StudioActions; uploadsEnabled?: boolean };
type Role = ReferenceInput["role"];

const roles: { value: Role; label: string }[] = [
  { value: "product", label: "商品主体" },
  { value: "product_detail", label: "商品细节" },
  { value: "character", label: "人物" },
  { value: "scene", label: "场景" },
  { value: "start_state", label: "起始状态" },
  { value: "end_state", label: "结束状态" },
];
const roleName = (role: Role) => roles.find(item => item.value === role)?.label ?? role;
const statusNames: Record<string, string> = {
  queued: "排队中", running: "进行中", waiting_approval: "等待范围审批",
  waiting_job: "等待图片任务", waiting_review: "等待人工审阅",
  attention: "需要处理", cancel_requested: "正在停止后续任务",
  completed: "已完成", failed: "失败", cancelled: "已取消",
};
const validityNames: Record<NonNullable<StudioState["run"]>["approval"]["validity"], string> = {
  none: "尚未审批", active: "授权有效", expired: "授权已过期",
  revoked: "授权已撤回", plan_changed: "范围已变化", run_closed: "任务已关闭",
  permission_missing: "当前权限不足", scope_insufficient: "授权范围不足",
};
const stepNames: Record<string, string> = {
  planned: "已规划", submitting: "提交中", pending: "等待结果",
  unknown: "结果待核对", succeeded: "已成功", failed: "失败",
};
const unitNames: Record<NonNullable<StudioState["run"]>["budget"]["units"][number]["unit"], string> = {
  usd_micros: "美元微单位", image_credit: "图片积分", video_second: "视频秒数",
};
const shortId = (id: string) => id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
function dateText(value: string | number): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "时间未知" : new Intl.DateTimeFormat("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date);
}
function Section({ number, title, aside, children }: { number: string; title: string; aside?: ReactNode; children: ReactNode }) {
  return <section className={styles.section}>
    <div className={styles.sectionHeading}><div><span className={styles.sectionNumber}>{number}</span><h2>{title}</h2></div>{aside}</div>
    {children}
  </section>;
}
function MediaPreview({ path, alt }: { path: string; alt: string }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  return <div className={styles.mediaFrame}>
    {failed ? <div className={styles.mediaFailure}><span>图片加载失败</span><button type="button" className={styles.textButton} onClick={() => { setAttempt(n => n + 1); setFailed(false); }}>重试显示</button></div>
      : <img key={attempt} src={path} alt={alt} loading="lazy" onError={() => setFailed(true)} />}
  </div>;
}

export function StudioView({ state, actions, uploadsEnabled = false }: Props) {
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [selected, setSelected] = useState<ReferenceInput[]>([]);
  const [brief, setBrief] = useState("");
  const [imageCount, setImageCount] = useState(1);
  const sending = state.pending?.status === "sending" || state.writeLocked;
  const cannotWrite = sending || !!state.pending || state.sessionExpired;
  const uploadLocked = uploadsEnabled && (state.upload.status === "sending" || state.upload.status === "unknown");
  const cannotStartWork = cannotWrite || uploadLocked;
  const cannotNavigate = sending || state.navigationBlocked || state.sessionExpired;
  const referencesValid = selected.length >= 1 && selected.length <= 6 && selected.every(item => item.label.trim().length >= 1 && item.label.trim().length <= 80);
  const briefValid = brief.trim().length >= 1 && brief.trim().length <= 4000;
  const canCreate = !!state.threadId && !cannotStartWork && referencesValid && briefValid;
  const assetById = new Map(state.assets.items.map(asset => [asset.id, asset]));
  const currentStatus = state.run ? statusNames[state.run.status] ?? state.run.status : null;

  function toggleAsset(asset: Asset) {
    setSelected(current => current.some(item => item.asset_id === asset.id)
      ? current.filter(item => item.asset_id !== asset.id)
      : current.length >= 6 ? current : [...current, { asset_id: asset.id, role: "product", label: "" }]);
  }
  function updateReference(id: string, update: Partial<ReferenceInput>) {
    setSelected(current => current.map(item => item.asset_id === id ? { ...item, ...update } : item));
  }
  function moveReference(index: number, direction: -1 | 1) {
    setSelected(current => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate) return;
    const input: CreateRunInput = {
      brief: brief.trim(),
      reference_assets: selected.map(item => ({ asset_id: item.asset_id, role: item.role, label: item.label.trim() })),
      image_count: imageCount,
    };
    void actions.createRun(input);
  }
  function selectThread(id: string) {
    if (cannotNavigate) return;
    setDirectoryOpen(false);
    void actions.selectThread(id);
  }
  function selectRun(id: string) {
    if (cannotNavigate) return;
    setDirectoryOpen(false);
    void actions.selectRun(id);
  }

  const artifactGroups = new Map<string, Artifact[]>();
  for (const artifact of state.artifacts.items) {
    const key = `${artifact.planDigest}:${artifact.stepNumber}`;
    artifactGroups.set(key, [...(artifactGroups.get(key) ?? []), artifact]);
  }
  for (const group of artifactGroups.values()) group.sort((a, b) => a.position - b.position);
  const stepEvents = new Map<number, string>();
  for (const event of state.events) if (event.type === "step_status" && event.stepNumber && event.stepStatus) stepEvents.set(event.stepNumber, event.stepStatus);

  return <div className={styles.studio}>
    <div className={styles.mobileBar}>
      <button type="button" className={styles.outlineButton} disabled={cannotNavigate} aria-expanded={directoryOpen} aria-controls="agent-studio-directory" onClick={() => setDirectoryOpen(open => !open)}>{directoryOpen ? "收起目录" : "打开目录"}</button>
      <span>{state.threadId ? `会话 ${shortId(state.threadId)}` : "尚未选择会话"}</span>
    </div>
    <aside id="agent-studio-directory" className={`${styles.sidebar} ${directoryOpen ? styles.sidebarOpen : ""}`} aria-label="会话与任务目录">
      <div className={styles.sidebarTop}><span className={styles.eyebrow}>LAMPSTAGE / STUDIO</span><h1>图片工作台</h1><p>从已有素材，开始一次清晰的创作。</p></div>
      <div className={styles.sidebarBlock}>
        <div className={styles.sidebarHeading}><h2>会话</h2><button type="button" className={styles.smallButton} disabled={sending || state.sessionExpired || state.threads.loading} onClick={() => void actions.refreshThreads()}>刷新目录</button></div>
        <button type="button" className={styles.primaryButton} disabled={cannotStartWork} onClick={() => void actions.createThread()}>创建会话</button>
        {state.threads.loading && <p className={styles.quiet}>正在读取会话…</p>}
        {state.threads.error && <p className={styles.inlineError} role="alert">{state.threads.error}</p>}
        {state.threads.loaded && state.threads.items.length === 0 && <p className={styles.quiet}>还没有会话。创建一个会话后即可安排图片任务。</p>}
        <div className={styles.directoryList}>{state.threads.items.map(thread => <button key={thread.id} type="button" className={styles.directoryItem} aria-current={state.threadId === thread.id ? "true" : undefined} disabled={cannotNavigate} onClick={() => selectThread(thread.id)}><strong>{dateText(thread.createdAt)}</strong><small>会话 {shortId(thread.id)}</small></button>)}</div>
        {state.threads.nextCursor && <button type="button" className={styles.smallButton} disabled={cannotNavigate || state.threads.loading} onClick={() => void actions.loadMoreThreads()}>加载更多会话</button>}
      </div>
      <div className={styles.sidebarBlock}>
        <div className={styles.sidebarHeading}><h2>当前会话的任务</h2><button type="button" className={styles.smallButton} disabled={sending || state.sessionExpired || !state.threadId || state.runs.loading} onClick={() => void actions.refreshRuns()}>刷新</button></div>
        {!state.threadId ? <p className={styles.quiet}>先选择一个会话。</p> : <>
          {state.runs.loading && <p className={styles.quiet}>正在读取任务…</p>}
          {state.runs.error && <p className={styles.inlineError} role="alert">{state.runs.error}</p>}
          {state.runs.loaded && state.runs.items.length === 0 && <p className={styles.quiet}>此会话暂无任务。</p>}
          <div className={styles.directoryList}>{state.runs.items.map(run => <button key={run.id} type="button" className={styles.directoryItem} aria-current={state.runId === run.id ? "true" : undefined} disabled={cannotNavigate} onClick={() => selectRun(run.id)}><strong>{statusNames[run.status] ?? run.status}</strong><small>任务 {shortId(run.id)}</small></button>)}</div>
          {state.runs.nextCursor && <button type="button" className={styles.smallButton} disabled={cannotNavigate || state.runs.loading} onClick={() => void actions.loadMoreRuns()}>加载更多任务</button>}
        </>}
      </div>
    </aside>

    <main className={styles.main}>
      <header className={styles.hero}><div><span className={styles.eyebrow}>IMAGE CREATION / 01</span><h1>从素材到作品</h1><p>排列参考素材，说明想要的画面；确认范围后查看任务进度和正式作品。</p></div><span className={styles.heroMark} aria-hidden="true">L<span>.</span></span></header>
      {state.sessionExpired && <div className={styles.alert} role="alert">登录已失效，请重新登录后继续。</div>}
      {state.error && <div className={styles.alert} role="alert">{state.error}</div>}
      {state.notice && <div className={styles.notice} role="status">{state.notice}</div>}
      {state.pending && <div className={styles.pending} role="status"><div><strong>{state.pending.status === "sending" ? "正在提交请求" : state.pending.status === "conflict" ? "本次请求发生冲突" : "请求结果尚未确认"}</strong><p>{state.pending.kind === "create_thread" ? "创建会话没有自动重试。请先刷新会话目录查找已有会话；若未找到，可明确放弃本地意图后另建。" : state.pending.status === "conflict" ? "请刷新当前任务并重新审阅。不要继续重试这次冲突请求。" : "本次请求的内容已固定。可用原请求重试，或明确放弃本地意图；放弃不会取消服务器上的任务。"}</p></div><div className={styles.pendingActions}>{state.pending.canRetry && <button type="button" className={styles.outlineButton} disabled={sending} onClick={() => void actions.retryPending()}>重试本次请求</button>}{state.pending.status !== "sending" && <button type="button" className={styles.outlineButton} onClick={() => actions.abandonPending()}>放弃本地意图</button>}</div></div>}
      {state.stale && <div className={styles.stale}>当前信息可能已过时。<button type="button" className={styles.textButton} disabled={sending || state.sessionExpired} onClick={() => void actions.refreshCurrent()}>手动刷新</button></div>}

      <Section number="01" title="素材与需求" aside={<span className={styles.sectionMeta}>{uploadsEnabled ? "上传或选择已有素材 / 仅支持 1:1" : "已有素材 / 仅支持 1:1"}</span>}>
        <form onSubmit={submit} className={styles.form}>
          {uploadsEnabled && <div className={styles.uploadZone}>
            <div><h3>上传参考素材</h3><p>JPEG、PNG、WebP，单张不超过 5 MiB。上传后请在素材目录中手动选择。</p></div>
            <div className={styles.uploadControls}>
              <label htmlFor="studio-upload-file">选择图片文件</label>
              <input id="studio-upload-file" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={cannotWrite || state.upload.status === "sending" || state.upload.status === "unknown"} onChange={event => { actions.selectUpload(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
              {state.upload.status === "ready" && <button type="button" className={styles.primaryButton} disabled={cannotWrite} onClick={() => void actions.upload()}>上传素材</button>}
              {state.upload.status === "sending" && <button type="button" className={styles.outlineButton} onClick={() => actions.cancelUpload()}>取消本次等待</button>}
              {state.upload.status === "unknown" && <button type="button" className={styles.outlineButton} disabled={cannotWrite} onClick={() => void actions.retryUpload()}>用原文件重试</button>}
              {(state.upload.status === "ready" || state.upload.status === "unknown" || state.upload.status === "failed" || state.upload.status === "success") && <button type="button" className={styles.smallButton} onClick={() => actions.abandonUpload()}>放弃本地上传</button>}
            </div>
            {state.upload.sizeBytes !== null && state.upload.mime && <p className={styles.uploadMeta}>图片类型 {state.upload.mime} · 大小 {(state.upload.sizeBytes / 1024 / 1024).toFixed(2)} MiB</p>}
            {state.upload.error && <p className={styles.inlineError} role="alert">{state.upload.error}</p>}
            <p className={styles.uploadStatus} role="status">{state.upload.status === "ready" ? "图片已准备好，请明确点击上传。" : state.upload.status === "sending" ? "正在上传图片。取消仅停止等待，服务器可能已经收到。" : state.upload.status === "unknown" ? "上传结果尚未确认，服务器可能已经收到。请用原图片重试，或放弃本地意图。" : state.upload.status === "failed" ? "本次上传未成功，可重新选择图片。" : state.upload.status === "success" ? state.upload.reused ? "此图片已在当前账户的素材中，已加入目录。请手动选择并设置角色、标签。" : "上传成功，已加入素材目录。请手动选择并设置角色、标签。" : "选择一张图片后再上传。"}</p>
          </div>}
          <div className={styles.fieldIntro}><div><h3>选择参考素材</h3><p>选择 1–6 张素材。顺序将用于本次任务范围。</p></div><button type="button" className={styles.smallButton} disabled={sending || state.sessionExpired || state.assets.loading} onClick={() => void actions.refreshAssets()}>刷新素材</button></div>
          {state.assets.loading && <p className={styles.quiet}>正在读取已有素材…</p>}
          {state.assets.error && <p className={styles.inlineError} role="alert">{state.assets.error}</p>}
          {state.assets.loaded && state.assets.items.length === 0 && <div className={styles.empty}>{uploadsEnabled ? "当前没有可用素材。可以先在上方上传一张图片。" : "当前没有可用的 Agent 素材。请稍后刷新素材列表。"}</div>}
          <div className={styles.assetGrid}>{state.assets.items.map(asset => {
            const order = selected.findIndex(item => item.asset_id === asset.id);
            return <div key={asset.id} className={styles.assetTile} data-selected={order >= 0}><MediaPreview key={asset.contentPath} path={asset.contentPath} alt={`素材 ${shortId(asset.id)}`} /><button type="button" className={styles.assetSelect} aria-label={`${order < 0 ? "选择" : "取消选择"}素材 ${shortId(asset.id)}`} aria-pressed={order >= 0} disabled={sending || (order < 0 && selected.length >= 6)} onClick={() => toggleAsset(asset)}><span>{shortId(asset.id)}</span><strong>{order < 0 ? "选择" : `第 ${order + 1} 张`}</strong></button></div>;
          })}</div>
          {state.assets.nextCursor && <button type="button" className={styles.outlineButton} disabled={cannotNavigate || state.assets.loading} onClick={() => void actions.loadMoreAssets()}>加载更多素材</button>}
          <div className={styles.selectedHeader}><h3>参考顺序</h3><span>{selected.length} / 6</span></div>
          {selected.length === 0 ? <p className={styles.quiet}>尚未选择素材。</p> : <ol className={styles.referenceList}>{selected.map((item, index) => <li key={item.asset_id} className={styles.referenceRow}><div className={styles.referenceIdentity}><span className={styles.ordinal}>{String(index + 1).padStart(2, "0")}</span><span>素材 {shortId(item.asset_id)}{!assetById.has(item.asset_id) && <small>（已从当前素材页移除，提交前请确认）</small>}</span></div><div className={styles.referenceFields}><label>角色<select value={item.role} disabled={sending} onChange={event => updateReference(item.asset_id, { role: event.target.value as Role })}>{roles.map(role => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label><label>标签<input value={item.label} maxLength={80} disabled={sending} onChange={event => updateReference(item.asset_id, { label: event.target.value })} aria-describedby={`label-help-${index}`} /></label></div><div className={styles.referenceControls}><span id={`label-help-${index}`} className={styles.quiet}>1–80 字</span><button type="button" className={styles.smallButton} disabled={sending || index === 0} onClick={() => moveReference(index, -1)} aria-label={`上移素材 ${shortId(item.asset_id)}`}>上移</button><button type="button" className={styles.smallButton} disabled={sending || index === selected.length - 1} onClick={() => moveReference(index, 1)} aria-label={`下移素材 ${shortId(item.asset_id)}`}>下移</button></div></li>)}</ol>}
          <div className={styles.briefRow}><label htmlFor="studio-brief">画面需求</label><span>{brief.length} / 4000</span></div>
          <textarea id="studio-brief" rows={5} minLength={1} maxLength={4000} value={brief} disabled={sending} onChange={event => setBrief(event.target.value)} placeholder="描述希望呈现的画面、主体和用途" />
          <div className={styles.formFooter}><label className={styles.countField}>输出图片数量<select value={imageCount} disabled={sending} onChange={event => setImageCount(Number(event.target.value))}>{[1, 2, 3, 4].map(count => <option key={count} value={count}>{count} 张</option>)}</select></label><span className={styles.ratio}>画幅比例 <strong>1:1</strong></span><button type="submit" className={styles.primaryButton} disabled={!canCreate}>创建图片任务</button></div>
          {!state.threadId && <p className={styles.quiet}>请选择或创建会话后提交任务。</p>}
        </form>
      </Section>

      <Section number="02" title="任务范围与授权" aside={state.run && <span className={styles.sectionMeta}>任务 {shortId(state.run.id)}</span>}>
        {!state.run ? <div className={styles.empty}>选择任务后，在此审阅服务器返回的范围与授权。</div> : <div className={styles.scope}>
          <div className={styles.scopeTop}><div><span className={styles.eyebrow}>当前任务范围</span><h3>{state.run.plan.image ? "图片生成" : "范围暂不可识别"}</h3></div><span className={styles.statusPill}>{currentStatus}</span></div>
          <dl className={styles.scopeFacts}><div><dt>模型</dt><dd>{state.run.plan.image?.modelId ?? "未提供"}</dd></div><div><dt>画幅</dt><dd>{state.run.plan.image?.aspectRatio === "1_1" ? "1:1" : "未提供"}</dd></div><div><dt>图片数量</dt><dd>{state.run.plan.image?.outputCount ?? state.run.plan.outputCount}</dd></div><div><dt>审批状态</dt><dd>{validityNames[state.run.approval.validity]}</dd></div></dl>
          {state.run.plan.image && <div className={styles.scopeReferences}><h4>参考顺序</h4><ol>{state.run.plan.image.references.map((reference, index) => <li key={`${reference.asset_id}-${index}`}><span>{String(index + 1).padStart(2, "0")}</span><strong>{roleName(reference.role)}</strong><span>{reference.label}</span><small>{shortId(reference.asset_id)}</small></li>)}</ol></div>}
          <div className={styles.budget}><h4>本计划授权上限</h4><p>以下数值均为审批范围的授权计量。美元微单位为计量单位，并非实际费用；图片积分上限不是账户余额，已确认结算与释放也不代表实际账单或退款。</p><div className={styles.budgetRows}>{state.run.budget.units.map(row => <div key={row.unit}><strong>{unitNames[row.unit]}</strong><span>上限 {row.authorizedUpperBound}</span><small>保留 {row.held} · 已确认结算 {row.confirmedSettled} · 已确认释放 {row.confirmedReleased} · 待核对 {row.unresolved}</small></div>)}</div></div>
          <div className={styles.scopeBottom}><div><small>范围摘要 {shortId(state.run.planDigest)} · 修订 {state.run.revision}</small>{state.run.approval.expiresAt && <small>授权至 {dateText(state.run.approval.expiresAt)}</small>}</div><div className={styles.actionRow}>{state.run.actions.approve && <button type="button" className={styles.primaryButton} disabled={cannotStartWork || state.stale} onClick={() => void actions.approve()}>同意本次范围并开始</button>}{state.run.actions.cancel && <button type="button" className={styles.outlineButton} disabled={cannotWrite || state.stale} onClick={() => void actions.cancel()}>取消后续任务</button>}</div></div>
        </div>}
      </Section>

      <Section number="03" title="状态与进度" aside={<button type="button" className={styles.smallButton} disabled={sending || state.sessionExpired || !state.runId} onClick={() => void actions.refreshCurrent()}>手动刷新</button>}>
        {!state.run ? <div className={styles.empty}>尚未选择任务。状态会在任务创建后显示。</div> : <div className={styles.progress}><div className={styles.progressMain}><span className={styles.statusPill}>{currentStatus}</span><p>{state.run.status === "attention" ? "任务需要处理，请核对当前状态。" : state.run.status === "cancel_requested" ? "已请求停止后续任务，仍需等待当前状态更新。" : state.run.status === "completed" ? "任务已完成，可查看正式作品。" : state.run.status === "failed" ? "任务失败，请查看已返回的作品及当前状态。" : state.run.status === "waiting_approval" ? "请审阅上方任务范围并决定是否授权。" : "进度以当前任务快照为准。"}</p></div><div className={styles.progressMeta}><span>修订 {state.run.revision}</span><span>{state.observation === "active" ? "正在观察进度" : state.observation === "manual" ? "自动观察已停止，请手动刷新" : state.observation === "paused" ? "观察已暂停，请手动刷新" : "按需刷新"}</span></div>{stepEvents.size > 0 && <div className={styles.stepEvents}><strong>增量事件提示</strong>{[...stepEvents].sort((a, b) => a[0] - b[0]).map(([number, status]) => <span key={number}>步骤 {number} · {stepNames[status] ?? status}</span>)}</div>}{state.events.length > 0 && <p className={styles.eventNote}>已接收 {state.events.length} 条增量事件；任务状态以当前快照为准。</p>}</div>}
      </Section>

      <Section number="04" title="正式作品" aside={<span className={styles.sectionMeta}>仅展示已返回的图片</span>}>
        {!state.runId ? <div className={styles.empty}>选择任务后查看作品。</div> : <>
          {state.artifacts.loading && <p className={styles.quiet}>正在读取作品…</p>}
          {state.artifacts.error && <p className={styles.inlineError} role="alert">{state.artifacts.error}</p>}
          {state.artifacts.loaded && state.artifacts.items.length === 0 && <div className={styles.empty}>目前没有已返回的正式作品。任务进行中时，已成功的部分作品会在这里出现。</div>}
          {[...artifactGroups].map(([key, group]) => <div key={key} className={styles.artifactGroup}><div className={styles.groupHeader}><h3>步骤 {group[0].stepNumber}</h3><span>范围 {shortId(group[0].planDigest)}</span></div><div className={styles.artifactGrid}>{group.map(artifact => <article key={artifact.id} className={styles.artifactCard}><MediaPreview key={artifact.contentPath} path={artifact.contentPath} alt={`步骤 ${artifact.stepNumber} 作品 ${artifact.position}`} /><div className={styles.artifactDetails}><strong>位置 {artifact.position}</strong><span>尚未进行视觉审核</span><small>{dateText(artifact.createdAt)}</small>{sending ? <span className={styles.disabledDownload}>提交期间暂不可下载</span> : <a className={styles.outlineButton} href={artifact.downloadPath} download>下载作品</a>}</div></article>)}</div></div>)}
          {state.artifacts.nextCursor && <button type="button" className={styles.outlineButton} disabled={cannotNavigate || state.artifacts.loading} onClick={() => void actions.loadMoreArtifacts()}>加载更多作品</button>}
        </>}
      </Section>
    </main>
  </div>;
}
