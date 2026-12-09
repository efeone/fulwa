const MAX_VIDEO_MB = 500;
const ALLOWED_TYPES = ["video/webm", "video/mp4", "video/quicktime"];

frappe.ui.form.on("Delivery Note", {
  refresh(frm) {
    if (frm.is_new()) return;
    if (frm.doc.docstatus === 0) {
      frm.add_custom_button("Record Packing Video", () => record_dialog(frm));
    }
    if (frm.doc.package_video_key) {
      frm.add_custom_button("View Packing Video", async () => {
        const r = await frappe.call("fulwa.api.get_packing_view_url",
          { delivery_note: frm.doc.name });
        window.open(r.message, "_blank");
      });
    }
  },
});

function record_dialog(frm) {
  let stream = null, rec = null, chunks = [];
  let blob = null, content_type = null, preview_url = null;
  let state = "choose"; // choose | recording | ready | uploading

  const d = new frappe.ui.Dialog({
    title: "Packing Video",
    fields: [],
    onhide: () => {
      stop_stream();
      if (preview_url) URL.revokeObjectURL(preview_url);
    },
  });

  d.set_primary_action("Upload", upload);
  const $root = $('<div class="pv-root"></div>').appendTo(d.$body);

  // ---------- icons ----------
  const svg = (inner) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24"
          fill="none" stroke="currentColor" stroke-width="1.6"
          stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

  const ICON_DEVICE = svg(
    '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>' +
    '<line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>'
  );
  const ICON_CAMERA = svg(
    '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>' +
    '<circle cx="12" cy="13" r="4"/>'
  );

  // ---------- rendering ----------
  function render() {
    const drop_style =
      "border:1px dashed var(--border-color);border-radius:8px;" +
      "padding:48px 16px;text-align:center;";

    if (state === "choose") {
      const opt_style =
        "background:none;border:none;display:inline-flex;flex-direction:column;" +
        "align-items:center;gap:6px;margin:0 14px;cursor:pointer;color:var(--text-muted);";
      const icon_style =
        "width:40px;height:40px;border-radius:10px;background:var(--control-bg);" +
        "display:flex;align-items:center;justify-content:center;color:var(--text-color);";

      $root.html(`
        <div class="pv-drop" style="${drop_style}">
          <div style="margin-bottom:16px;color:var(--text-color)">
            Drag and drop a video here or upload from
          </div>
          <button type="button" class="pv-device" style="${opt_style}">
            <span style="${icon_style}">${ICON_DEVICE}</span>
            <span>My Device</span>
          </button>
          <button type="button" class="pv-camera" style="${opt_style}">
            <span style="${icon_style}">${ICON_CAMERA}</span>
            <span>Camera</span>
          </button>
          <input type="file" class="pv-file" style="display:none"
                 accept="video/webm,video/mp4,video/quicktime">
        </div>`);
      d.get_primary_btn().hide();
    } else if (state === "recording") {
      $root.html(`
        <video class="pv-live" autoplay muted playsinline
               style="width:100%;border-radius:8px;background:#000"></video>
        <div style="text-align:center;margin-top:12px">
          <button type="button" class="btn btn-danger pv-stop">Stop Recording</button>
        </div>`);
      d.get_primary_btn().hide();
    } else if (state === "ready") {
      $root.html(`
        <video class="pv-preview" controls playsinline src="${preview_url}"
               style="width:100%;border-radius:8px;background:#000"></video>
        <div class="text-muted" style="margin-top:8px">
          ${frappe.utils.escape_html(blob.name || "Recorded video")}
          (${(blob.size / 1024 / 1024).toFixed(1)} MB)
          &nbsp;<a href="#" class="pv-reset">Choose another</a>
        </div>`);
      d.get_primary_btn().show().prop("disabled", false).text("Upload");
    } else if (state === "uploading") {
      $root.html(`
        <div class="text-center text-muted" style="padding:48px 16px">
          Uploading… please don't close this window
        </div>`);
      d.get_primary_btn().show().prop("disabled", true).text("Uploading...");
    }
  }

  // ---------- events (delegated, survive re-render) ----------
  $root.on("click", ".pv-device", () => $root.find(".pv-file")[0].click());
  $root.on("click", ".pv-camera", start_recording);
  $root.on("click", ".pv-stop", () => rec && rec.state !== "inactive" && rec.stop());
  $root.on("click", ".pv-reset", (e) => { e.preventDefault(); reset(); });

  $root.on("change", ".pv-file", (e) => {
    const f = e.target.files[0];
    if (f) set_video(f, f.type);
  });

  $root.on("dragover", ".pv-drop", (e) => {
    e.preventDefault();
    $(e.currentTarget).css("background", "var(--control-bg)");
  });
  $root.on("dragleave", ".pv-drop", (e) => {
    $(e.currentTarget).css("background", "");
  });
  $root.on("drop", ".pv-drop", (e) => {
    e.preventDefault();
    $(e.currentTarget).css("background", "");
    const f = e.originalEvent.dataTransfer.files[0];
    if (f) set_video(f, f.type);
  });

  // ---------- logic ----------
  function stop_stream() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  function reset() {
    if (preview_url) URL.revokeObjectURL(preview_url);
    preview_url = null;
    blob = null;
    content_type = null;
    state = "choose";
    render();
  }

  function set_video(b, type) {
    stop_stream();
    if (!ALLOWED_TYPES.includes(type)) {
      frappe.msgprint("Unsupported format. Use webm, mp4 or mov.");
      return reset();
    }
    if (b.size > MAX_VIDEO_MB * 1024 * 1024) {
      frappe.msgprint(`File is larger than ${MAX_VIDEO_MB} MB`);
      return reset();
    }
    if (preview_url) URL.revokeObjectURL(preview_url);
    blob = b;
    content_type = type;
    preview_url = URL.createObjectURL(b);
    state = "ready";
    render();
  }

  async function start_recording() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch (e) {
      return frappe.msgprint("Could not access camera/microphone");
    }
    state = "recording";
    render();
    $root.find(".pv-live")[0].srcObject = stream;

    const mime = ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"]
      .find((m) => MediaRecorder.isTypeSupported(m));
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      const type = (rec.mimeType || "video/webm").split(";")[0];
      set_video(new Blob(chunks, { type }), type);
    };
    rec.start();
  }

  async function upload() {
    if (!blob) return frappe.msgprint("Choose or record a video first");
    state = "uploading";
    render();
    try {
      const r = await frappe.call("fulwa.api.get_packing_upload_url",
        { delivery_note: frm.doc.name, content_type });
      const resp = await fetch(r.message.url, {
        method: "PUT", body: blob, headers: { "Content-Type": content_type },
      });
      if (!resp.ok) throw new Error("Upload failed");
      await frappe.call("fulwa.api.save_packing_video",
        { delivery_note: frm.doc.name, key: r.message.key });
      d.hide();
      frm.reload_doc();
    } catch (e) {
      frappe.msgprint("Upload failed, try again");
      state = "ready";
      render();
    }
  }

  d.show();
  render();
}