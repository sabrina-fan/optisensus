// 预编译的导演台仅向同源画布暴露动画相关操作。场景读数和时间轴均为副本。
export function installDirectorAnimation(store, presets, exportMovie) {
  let revision = 0;
  const edits = new WeakSet();
  const listeners = new Set();
  const canUndo = state => edits.has(state.undoStack.at(-1));
  const available = o => o.kind === "character" && o.characterRig && !o.crowdId && !o.locked && o.visible;
  const activeCamera = state => state.project.cameras.find(c => c.id === state.project.activeCameraId);
  store.subscribe((state, previous) => {
    if (previous.project !== state.project) revision++;
    if (previous.viewMode !== state.viewMode) document.documentElement.toggleAttribute("data-camera-view", state.viewMode === "camera");
    if (previous.project !== state.project || previous.timelinePlaying !== state.timelinePlaying ||
        previous.timelineOpen !== state.timelineOpen || previous.timelineHeight !== state.timelineHeight ||
        previous.timelineExporting !== state.timelineExporting || previous.selectedObjectId !== state.selectedObjectId ||
        previous.undoStack !== state.undoStack) {
      for (const notify of listeners) notify();
    }
  });

  window.directorAnimation = {
    setPanelOpen(open) {
      document.documentElement.toggleAttribute("data-codex-panel", open);
      document.documentElement.toggleAttribute("data-camera-view", store.getState().viewMode === "camera");
    },
    subscribe(notify) {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    status() {
      const state = store.getState();
      const actors = state.project.objects.filter(available);
      return {
        actor: actors.find(o => o.id === state.selectedObjectId)?.name || (actors.length === 1 ? actors[0].name : ""),
        actors: actors.length,
        camera: activeCamera(state)?.name || "",
        height: state.timelineOpen ? state.timelineHeight : 0,
        playing: state.timelinePlaying,
        exporting: state.timelineExporting,
        undoable: canUndo(state),
        animated: state.project.timeline.tracks.length > 0,
        duration: state.project.timeline.durationSeconds,
      };
    },
    read() {
      const { project, selectedObjectId, timelineTime } = store.getState();
      const actors = project.objects.filter(available)
        .map(({ id, name, transform, characterRig }) => ({ id, name, transform, controls: characterRig.controls }));
      const camera = activeCamera(store.getState());
      const cameraObject = camera && project.objects.find(o => o.linkedCameraId === camera.id);
      return structuredClone({
        revision, selectedObjectId: cameraObject && selectedObjectId === cameraObject.id ? camera.id : selectedObjectId,
        time: timelineTime, actors, presets, timeline: project.timeline,
        camera: camera && { id: camera.id, name: camera.name, transform: camera.transform,
          fov: camera.fov, target: camera.target, tracking: camera.targetMode === "object", locked: !!cameraObject?.locked },
      });
    },
    apply(expected, timeline) {
      const state = store.getState();
      if (revision !== expected || state.timelineExporting || state.undoBatchDepth || state.timelineKeyframePreview) return false;
      state.applyDirectorTimeline(structuredClone(timeline));
      const next = store.getState();
      const entry = next.undoStack.at(-1);
      if (!entry || entry === state.undoStack.at(-1)) return false;
      edits.add(entry);
      for (const notify of listeners) notify();
      return true;
    },
    undo() {
      const state = store.getState();
      if (state.timelineExporting || state.undoBatchDepth || !canUndo(state)) return false;
      state.undo();
      return true;
    },
    play() {
      const state = store.getState();
      if (state.timelineExporting) return;
      if (!state.timelineOpen) state.toggleTimeline();
      if (!state.timelinePlaying) {
        if (activeCamera(state) && state.viewMode !== "camera") state.setViewMode("camera");
        if (state.timelineTime >= state.project.timeline.durationSeconds) state.setTimelineTime(0);
      }
      state.setTimelinePlaying(!state.timelinePlaying);
    },
    exportMovie() {
      if (store.getState().timelineExporting) throw new Error("视频正在导出");
      return exportMovie();
    },
  };
}
