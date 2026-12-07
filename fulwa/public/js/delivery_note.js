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
  const d = new frappe.ui.Dialog({
    title: "Packing Video",
    fields: [{ fieldtype: "HTML", fieldname: "v" }],
    primary_action_label: "Start",
  });
  d.get_field("v").$wrapper.html('<video id="pv" autoplay muted style="width:100%"></video>');
  let rec, chunks = [], stream, state = "idle";

  d.set_primary_action("Start", async () => {
    if (state === "idle") {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      document.getElementById("pv").srcObject = stream;
      rec = new MediaRecorder(stream, { mimeType: "video/webm" });
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => upload(new Blob(chunks, { type: "video/webm" }));
      rec.start();
      state = "recording";
      d.set_primary_action("Stop & Upload", () => rec.stop());
    }
  });

  async function upload(blob) {
    stream.getTracks().forEach((t) => t.stop());
    d.set_primary_action("Uploading...", () => {});
    const r = await frappe.call("fulwa.api.get_packing_upload_url",
      { delivery_note: frm.doc.name });
    const resp = await fetch(r.message.url, {
      method: "PUT", body: blob, headers: { "Content-Type": "video/webm" },
    });
    if (!resp.ok) { frappe.msgprint("Upload failed, try again"); return; }
    await frappe.call("fulwa.api.save_packing_video",
      { delivery_note: frm.doc.name, key: r.message.key });
    d.hide();
    frm.reload_doc();
  }
  d.show();
}