"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createAgentApi } from "../../lib/agent-client/api";
import { createStudioController, initialStudioState } from "../../lib/agent-client/controller";
import { StudioView } from "./StudioView";

export interface AgentStudioProps {
  /** 宿主在账户或会话边界改变此非秘密标识；它不作为服务器身份。 */
  sessionEpoch: string | number;
  onSessionExpired(): void;
  uploadsEnabled?: boolean;
}

export function AgentStudio({ sessionEpoch, onSessionExpired, uploadsEnabled = false }: AgentStudioProps) {
  // React 在标识变化的同一次 render 卸下旧表单，不能等 effect 后才清除账户内容。
  return <SessionStudio key={`${typeof sessionEpoch}:${sessionEpoch}`} sessionEpoch={sessionEpoch} onSessionExpired={onSessionExpired} uploadsEnabled={uploadsEnabled} />;
}

function SessionStudio({ sessionEpoch, onSessionExpired, uploadsEnabled = false }: AgentStudioProps) {
  const [state, setState] = useState(() => initialStudioState(0, uploadsEnabled));
  const [controller, setController] = useState<ReturnType<typeof createStudioController> | null>(null);
  const callback = useRef(onSessionExpired); callback.current = onSessionExpired;
  const epoch = useRef(sessionEpoch); epoch.current = sessionEpoch;
  const initialUploadsEnabled = useRef(uploadsEnabled);
  useEffect(() => {
    const client = createStudioController({ api: createAgentApi(), sessionEpoch: epoch.current, uploadsEnabled: initialUploadsEnabled.current, onSessionExpired: () => callback.current() });
    const unsubscribe = client.subscribe(() => setState(client.getState()));
    setController(client); setState(client.getState());
    const visibility = () => client.setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", visibility); visibility(); void client.start();
    return () => { unsubscribe(); client.dispose(); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  // 账户切换的删除 commit 就使旧请求失效，不能等被动 effect 才隔离迟到 401。
  useLayoutEffect(() => () => controller?.dispose(), [controller]);
  useLayoutEffect(() => { controller?.setUploadsEnabled(uploadsEnabled); }, [controller, uploadsEnabled]);
  if (!controller) return <div role="status">正在载入图片工作台…</div>;
  return <StudioView key={state.identityVersion} state={state} actions={controller.actions} uploadsEnabled={uploadsEnabled} />;
}
