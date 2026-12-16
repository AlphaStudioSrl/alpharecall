import { createRoot } from "react-dom/client";
import { AdminApp } from "./app";
import { AdminToaster } from "./components/shared/admin-toaster";
import "@fontsource-variable/manrope";
import "@fontsource-variable/lexend";
import "@/font-metrics.css";
import "./admin.css";

// Shared primitives own body-level portal roots and copy their originating
// theme. Unrelated WordPress dialogs stay outside the plugin style scope.

const root = document.getElementById("alpharecall-admin-app");

if (root && window.AlphaRecallAdmin) {
  // The look the styles are written for (styles/looks.css); an older page shell printed without it gets it here.
  root.dataset.look = "c";
  root.dataset.size = "m";
  root.innerHTML = "";
  createRoot(root).render(
    <>
      <AdminApp />
      <AdminToaster />
    </>
  );

  // Remove boot loader after React mounts
  const loader = document.getElementById("ar-boot-loader");
  if (loader) {
    loader.style.transition = "opacity 0.3s ease";
    loader.style.opacity = "0";
    setTimeout(() => loader.remove(), 300);
  }
}
