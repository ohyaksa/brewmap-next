import React from "react";
import ReactDOM from "react-dom/client";
import { AuthProvider } from "./auth/AuthProvider";
import { Slice1RuntimeProvider } from "./features/slice1/Slice1RuntimeProvider";
import App from "./App";
import "./styles.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AuthProvider>
      <Slice1RuntimeProvider>
        <App />
      </Slice1RuntimeProvider>
    </AuthProvider>
  </React.StrictMode>
);
