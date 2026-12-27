"use client";

import { useEffect } from "react";
import { AppShell } from "@/components/app-shell";
import { workspaceView } from "@/components/web-nav";
import { useAppStore } from "@/lib/store";

// Keep the shell mounted across navigation: live terminals and unsaved editors belong to it.
// Store persistence is active on setView, so wait until the initial server read has finished.
export default function WorkspaceClient() {
  const ready = useAppStore((state) => state.hydrated);
  useEffect(() => {
    if (!ready) return;
    const followLocation = () => {
      const view = workspaceView(location.pathname);
      const state = useAppStore.getState();
      if (state.view !== view) state.setView(view);
      if (view === "overview" && location.pathname !== "/") history.replaceState(null, "", "/");
    };
    followLocation();
    const off = useAppStore.subscribe((state, before) => {
      if (before.view === state.view) return;
      const path = state.view === "overview" ? "/" : "/" + state.view;
      if (location.pathname !== path) history.pushState(null, "", path);
    });
    window.addEventListener("popstate", followLocation);
    return () => {
      off();
      window.removeEventListener("popstate", followLocation);
    };
  }, [ready]);

  return <AppShell />;
}
