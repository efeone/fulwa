import frappe
from vms.r2 import get_r2_client

ALLOWED_VIDEO_TYPES = {
    "video/webm": "webm",
    "video/mp4": "mp4",
    "video/quicktime": "mov",
}


def _bucket():
    return frappe.db.get_single_value("VMS Settings", "r2_bucket_name")


@frappe.whitelist()
def get_packing_upload_url(delivery_note, content_type="video/webm"):
    frappe.has_permission("Delivery Note", "write", delivery_note, throw=True)
    ext = ALLOWED_VIDEO_TYPES.get(content_type)
    if not ext:
        frappe.throw("Unsupported video format")
    key = f"delivery-notes/{delivery_note}.{ext}"
    url = get_r2_client().generate_presigned_url(
        "put_object",
        Params={"Bucket": _bucket(), "Key": key, "ContentType": content_type},
        ExpiresIn=3600,
    )
    return {"url": url, "key": key}


@frappe.whitelist()
def save_packing_video(delivery_note, key):
    frappe.has_permission("Delivery Note", "write", delivery_note, throw=True)

    # Only accept keys that belong to this delivery note
    if not key.startswith(f"delivery-notes/{delivery_note}."):
        frappe.throw("Invalid video key")

    # Confirm the file actually landed in R2
    try:
        get_r2_client().head_object(Bucket=_bucket(), Key=key)
    except Exception:
        frappe.throw("Video was not found in storage. Please upload again.")

    frappe.db.set_value("Delivery Note", delivery_note, "package_video_key", key)
    _push_to_vms_inbox(delivery_note, key)


def _push_to_vms_inbox(delivery_note, key):
    """Copy the video into the inbox/ folder of the same bucket.

    Replace the body if your VMS inbox is a DocType or another bucket.
    """
    bucket = _bucket()
    get_r2_client().copy_object(
        Bucket=bucket,
        Key=f"inbox/{key}",
        CopySource={"Bucket": bucket, "Key": key},
    )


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