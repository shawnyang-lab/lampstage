import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentStudio } from "../../components/agent-studio/AgentStudio";
import "./preview.css";

function Preview() {
  const [epoch, setEpoch] = useState(0);
  const [expired, setExpired] = useState(false);

  return <>
    <header className="offline-preview-header">
      <strong>隔离离线演示，模型/图片服务为模拟</strong>
      <span>8×8 色块仅用于链路验证，不代表图片效果验收。</span>
      <button id="offline-session" type="button" onClick={() => { setEpoch(value => value + 1); setExpired(false); }}>重建会话边界</button>
      {expired && <span role="status">演示宿主已收到会话失效通知</span>}
    </header>
    <AgentStudio sessionEpoch={epoch} onSessionExpired={() => setExpired(true)} />
  </>;
}

createRoot(document.getElementById("root")!).render(<Preview />);
