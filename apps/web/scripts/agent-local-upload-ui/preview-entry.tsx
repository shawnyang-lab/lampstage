import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { AgentStudio } from "../../components/agent-studio/AgentStudio";
import "./preview.css";

function Preview() {
  const [epoch, setEpoch] = useState(0);
  const [expired, setExpired] = useState(false);

  return <>
    <header className="offline-upload-preview-header">
      <strong>隔离离线上传验证：素材上传、目录和存储为真实隔离链路</strong>
      <span>模型与图片服务为模拟；生成结果只用于链路验证。</span>
      <button id="offline-session" type="button" onClick={() => { setEpoch(value => value + 1); setExpired(false); }}>重建会话边界</button>
      {expired && <span role="status">演示宿主已收到会话失效通知</span>}
    </header>
    <AgentStudio sessionEpoch={epoch} onSessionExpired={() => setExpired(true)} uploadsEnabled={true} />
  </>;
}

createRoot(document.getElementById("root")!).render(<Preview />);
