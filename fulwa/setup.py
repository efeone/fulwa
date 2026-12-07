from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

def after_install():
	create_custom_fields(get_delivery_note_custom_fields(), ignore_validate=True, update=True)

def after_migrate():
	after_install()

def before_uninstall():
	delete_custom_fields(get_delivery_note_custom_fields())

def delete_custom_fields(custom_fields: dict):
	"""
	Method to Delete custom fields
	args:
		custom_fields: a dict like `{'Task': [{fieldname: 'your_fieldname', ...}]}`
	"""
	for doctype, fields in custom_fields.items():
		frappe.db.delete(
			"Custom Field",
			{
				"fieldname": ("in", [field["fieldname"] for field in fields]),
				"dt": doctype,
			},
		)
		frappe.clear_cache(doctype=doctype)

def get_delivery_note_custom_fields():
	"""
	Custom fields that need to be added to the Delivery Note DocType
	"""
	return {
		"Delivery Note": [
			{
				"fieldname": "package_video_key",
				"fieldtype": "Data",
				"label": "Package Video Key",
				"insert_after": "return_against",
                "read_only": 1
			}
		]
	}