import frappe
from vms.r2 import get_r2_client

def _bucket():
    return frappe.db.get_single_value("VMS Settings", "r2_bucket_name")

@frappe.whitelist()
def get_packing_upload_url(delivery_note, content_type="video/webm"):
    frappe.has_permission("Delivery Note", "write", delivery_note, throw=True)
    key = f"delivery-notes/{delivery_note}.webm"
    url = get_r2_client().generate_presigned_url(
        "put_object",
        Params={"Bucket": _bucket(), "Key": key, "ContentType": content_type},
        ExpiresIn=3600,
    )
    return {"url": url, "key": key}

@frappe.whitelist()
def save_packing_video(delivery_note, key):
    frappe.has_permission("Delivery Note", "write", delivery_note, throw=True)
    frappe.db.set_value("Delivery Note", delivery_note, "package_video_key", key)

@frappe.whitelist()
def get_packing_view_url(delivery_note):
    frappe.has_permission("Delivery Note", "read", delivery_note, throw=True)
    key = frappe.db.get_value("Delivery Note", delivery_note, "package_video_key")
    if not key:
        frappe.throw("No packing video")
    return get_r2_client().generate_presigned_url(
        "get_object", Params={"Bucket": _bucket(), "Key": key}, ExpiresIn=3600
    )

def validate_video_before_submit(doc, method=None):
    if not doc.package_video_key:
        frappe.throw("The packing video has not been recorded. Please record it before submitting.")