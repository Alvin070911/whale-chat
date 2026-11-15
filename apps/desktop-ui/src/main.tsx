import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installSpringVars } from "./spring";
import "./styles.css";
// 后加的样式必须排在 styles.css 之后，否则会被基础规则盖掉
import "./styles/extra.css";

// 弹簧曲线变量要在任何动画之前就位，否则 transition 用 var() 会失效
installSpringVars();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
