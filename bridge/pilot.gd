extends Node

const PROTOCOL := 1
const BUFFER_BYTES := 32 * 1024 * 1024
const MAX_ITEMS := 250
const MAX_DEPTH := 6
const SECRET_WORDS: Array[String] = ["password", "secret", "token", "api_key"]
const BUTTONS := {"left": MOUSE_BUTTON_LEFT, "right": MOUSE_BUTTON_RIGHT, "middle": MOUSE_BUTTON_MIDDLE}
const PAD_BUTTONS := {
	"a": JOY_BUTTON_A, "b": JOY_BUTTON_B, "x": JOY_BUTTON_X, "y": JOY_BUTTON_Y,
	"lb": JOY_BUTTON_LEFT_SHOULDER, "rb": JOY_BUTTON_RIGHT_SHOULDER, "ls": JOY_BUTTON_LEFT_STICK, "rs": JOY_BUTTON_RIGHT_STICK,
	"back": JOY_BUTTON_BACK, "start": JOY_BUTTON_START, "guide": JOY_BUTTON_GUIDE,
	"up": JOY_BUTTON_DPAD_UP, "down": JOY_BUTTON_DPAD_DOWN, "left": JOY_BUTTON_DPAD_LEFT, "right": JOY_BUTTON_DPAD_RIGHT,
}
const PAD_AXES := {
	"left_x": JOY_AXIS_LEFT_X, "left_y": JOY_AXIS_LEFT_Y, "right_x": JOY_AXIS_RIGHT_X, "right_y": JOY_AXIS_RIGHT_Y,
	"left_trigger": JOY_AXIS_TRIGGER_LEFT, "right_trigger": JOY_AXIS_TRIGGER_RIGHT,
}

var _socket := WebSocketPeer.new()
var _greeted := false
var _pointer := Vector2.ZERO
var _held_buttons := 0
var _held_keys: Dictionary[Key, bool] = {}
var _touches: Dictionary[int, Vector2] = {}
var _plugged: Dictionary[int, bool] = {}
var _fired: Dictionary[StringName, bool] = {}
var _running_scale := 1.0


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	var url := _pilot_url()
	if not url.begins_with("ws://127.0.0.1:"):
		queue_free()
		return
	_socket.outbound_buffer_size = BUFFER_BYTES
	_socket.inbound_buffer_size = BUFFER_BYTES
	_socket.connect_to_url(url)


func _process(_delta: float) -> void:
	for action in InputMap.get_actions():
		if Input.is_action_pressed(action):
			_fired[action] = true
	_socket.poll()
	if _socket.get_ready_state() != WebSocketPeer.STATE_OPEN:
		return
	if not _greeted:
		_greeted = true
		_send({"hello": PROTOCOL, "engine": Engine.get_version_info().string, "platform": OS.get_name()})
	while _socket.get_available_packet_count() > 0:
		var request: Variant = JSON.parse_string(_socket.get_packet().get_string_from_utf8())
		if request is Dictionary:
			_answer(request)


# Godot releases every key when the window loses focus; a test in the background must keep them held.
func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT:
		for code: Key in _held_keys.keys():
			_press_key.call_deferred({"key": OS.get_keycode_string(code), "down": true})


func _pilot_url() -> String:
	if OS.has_feature("web"):
		var url: Variant = JavaScriptBridge.eval("new URLSearchParams(location.search).get('pilot') || ''", true)
		return str(url)
	return OS.get_environment("GODOT_PILOT_URL")


func _send(message: Dictionary) -> void:
	_socket.send_text(JSON.stringify(message))


func _answer(request: Dictionary) -> void:
	var args: Dictionary = request.get("args", {})
	var result: Dictionary
	match request.get("op", ""):
		"look":
			result = _look()
		"inspect":
			result = _inspect(args)
		"input":
			result = await _play_input(args.get("events", []))
		"screenshot":
			# In low processor mode an idle game draws nothing, so the wait would never end.
			var saves_power := OS.low_processor_usage_mode
			OS.low_processor_usage_mode = false
			await RenderingServer.frame_post_draw
			OS.low_processor_usage_mode = saves_power
			var image := get_tree().root.get_texture().get_image()
			result = {"png": Marshalls.raw_to_base64(image.save_png_to_buffer())}
		"frames":
			for i in int(args.get("count", 1)):
				await get_tree().process_frame
			result = {}
		"plug":
			_plug(int(args.device), args.connected)
			result = {"note": "Outside the browser the game gets the events, but Input.get_connected_joypads() stays empty."}
		"actions":
			result = _list_actions()
		"pace":
			_set_pace(args)
			result = {}
		"touch_profile":
			Input.emulate_touch_from_mouse = true
			result = {}
		"quit":
			_send({"id": request.id, "result": {}})
			get_tree().root.propagate_notification(NOTIFICATION_WM_CLOSE_REQUEST)
			await get_tree().create_timer(0.2, true, false, true).timeout
			get_tree().quit()
			return
		_:
			result = {"error": "Unknown operation: %s" % request.get("op", "")}
	_send({"id": request.id, "result": result})


#region What is on screen

func _look() -> Dictionary:
	var root := get_tree().root
	var items: Array[Dictionary] = []
	_collect_controls(root, root.get_final_transform(), Rect2(Vector2.ZERO, root.size), {}, items)
	_collect_world(root, items)
	var scene := get_tree().current_scene
	return {
		"window": [root.size.x, root.size.y],
		"scene": scene.scene_file_path if scene else "",
		"fps": Engine.get_frames_per_second(),
		"paused": get_tree().paused,
		"items": items.slice(0, MAX_ITEMS),
		"omitted": maxi(0, items.size() - MAX_ITEMS),
	}


func _collect_controls(node: Node, to_window: Transform2D, clip: Rect2, scroller: Dictionary, items: Array[Dictionary]) -> void:
	for child in node.get_children():
		var child_transform := to_window
		var child_clip := clip
		var child_scroller := scroller
		if child is Window:
			if not child.visible:
				continue
			child_transform = to_window * Transform2D(0.0, Vector2(child.position)) * child.get_final_transform()
		elif child is CanvasLayer and not child.visible:
			continue
		elif child is Control:
			if not child.is_visible_in_tree():
				continue
			var rect: Rect2 = child_transform * (child.get_global_transform_with_canvas() * Rect2(Vector2.ZERO, child.size))
			var described := _describe_control(child)
			if not described.is_empty():
				described.merge(_place(rect, clip))
				if not scroller.is_empty():
					described.scroller = scroller
				items.append(described)
			if child is BaseButton:
				continue
			if child.clip_contents or child is ScrollContainer:
				child_clip = clip.intersection(rect)
			if child is ScrollContainer:
				child_scroller = _place(rect, clip)
		_collect_controls(child, child_transform, child_clip, child_scroller, items)


func _describe_control(control: Control) -> Dictionary:
	var text := ""
	if control is BaseButton:
		text = _button_text(control)
	elif control is Label or control is RichTextLabel or control is LineEdit or control is TextEdit:
		text = control.text
	elif not (control is Range or control is ItemList or control is TabBar) or control is ScrollBar or control is ProgressBar:
		return {}
	if text.is_empty() and control is Label:
		return {}
	var item := {"kind": "control", "type": control.get_class(), "node": str(control.get_path()), "text": text}
	var label := control.accessibility_name if control.accessibility_name else control.tooltip_text
	if label:
		item.label = label
	if control is BaseButton:
		item.disabled = control.disabled
		if control.toggle_mode:
			item.pressed = control.button_pressed
	if control is Range:
		item.merge({"value": control.value, "min": control.min_value, "max": control.max_value})
	if control is LineEdit:
		item.placeholder = control.placeholder_text
		if control.secret:
			item.text = "[hidden]"
	if control.has_focus():
		item.focused = true
	return item


func _button_text(button: BaseButton) -> String:
	if button is Button and button.text:
		return button.text
	var parts := PackedStringArray()
	for label: Label in button.find_children("*", "Label", true, false):
		if label.visible and label.text:
			parts.append(label.text)
	return " ".join(parts)


func _place(rect: Rect2, clip: Rect2) -> Dictionary:
	var shown := rect.intersection(clip)
	var center := shown.get_center() if shown.has_area() else rect.get_center()
	return {
		"x": roundf(center.x), "y": roundf(center.y),
		"w": roundf(rect.size.x), "h": roundf(rect.size.y),
		"clipped": shown.get_area() < rect.get_area() * 0.4,
	}


func _collect_world(root: Window, items: Array[Dictionary]) -> void:
	var window_rect := Rect2(Vector2.ZERO, root.size)
	var to_window := root.get_final_transform()
	var boxes: Dictionary[Node3D, AABB] = {}
	for visual: VisualInstance3D in root.find_children("*", "GeometryInstance3D", true, false):
		if visual.is_visible_in_tree():
			var thing := _thing_of(visual) as Node3D
			if thing == null:
				thing = visual
			var box := visual.global_transform * visual.get_aabb()
			boxes[thing] = boxes[thing].merge(box) if thing in boxes else box
	var camera := root.get_camera_3d()
	if camera:
		for thing in boxes:
			var center := boxes[thing].get_center()
			if camera.is_position_behind(center):
				continue
			var at := to_window * camera.unproject_position(center)
			if window_rect.has_point(at):
				items.append({
					"kind": "3d", "type": thing.get_class(), "node": str(thing.get_path()), "text": str(thing.name),
					"x": roundf(at.x), "y": roundf(at.y), "distance": snappedf(camera.global_position.distance_to(center), 0.01),
					"position": _to_json(thing.global_position, 0),
				})
	var seen: Dictionary[Node, bool] = {}
	for visual: Node2D in root.find_children("*", "Node2D", true, false):
		if not (visual is Sprite2D or visual is AnimatedSprite2D or visual is Polygon2D or visual is CollisionObject2D):
			continue
		var thing := _thing_of(visual)
		if thing in seen or not visual.is_visible_in_tree():
			continue
		seen[thing] = true
		var at := to_window * visual.get_global_transform_with_canvas().origin
		if window_rect.has_point(at):
			items.append({
				"kind": "2d", "type": thing.get_class(), "node": str(thing.get_path()), "text": str(thing.name),
				"x": roundf(at.x), "y": roundf(at.y),
			})


func _thing_of(visual: Node) -> Node:
	var node := visual
	while node and node != get_tree().current_scene:
		if node.scene_file_path or node.get_script():
			return node
		node = node.get_parent()
	return visual

#endregion

#region Reading state

func _inspect(args: Dictionary) -> Dictionary:
	var node := get_tree().root.get_node_or_null(NodePath(str(args.get("node", ""))))
	if node == null:
		return {"error": "Node not found: %s" % args.get("node", "")}
	var property := str(args.get("property", ""))
	if property.is_empty():
		return {"value": _to_json(node, 0)}
	var value: Variant = node
	for part in property.split("."):
		if value is Object and part in value:
			value = value.get(part)
		elif value is Dictionary and value.has(part):
			value = value[part]
		elif value is Array and part.is_valid_int() and absi(int(part)) < value.size():
			value = value[int(part)]
		else:
			return {"error": "%s has no %s" % [args.node, property]}
	return {"value": _to_json(value, 0)}


func _to_json(value: Variant, depth: int) -> Variant:
	if depth > MAX_DEPTH:
		return "..."
	match typeof(value):
		TYPE_NIL, TYPE_BOOL, TYPE_INT, TYPE_STRING:
			return value
		TYPE_FLOAT:
			return snappedf(value, 0.0001) if is_finite(value) else str(value)
		TYPE_VECTOR2, TYPE_VECTOR2I:
			return [_to_json(value.x, depth), _to_json(value.y, depth)]
		TYPE_VECTOR3, TYPE_VECTOR3I:
			return [_to_json(value.x, depth), _to_json(value.y, depth), _to_json(value.z, depth)]
		TYPE_DICTIONARY:
			var entries := {}
			for key: Variant in value:
				entries[str(key)] = "[hidden]" if _is_secret(str(key)) else _to_json(value[key], depth + 1)
			return entries
		TYPE_OBJECT:
			return _object_to_json(value, depth)
	if value is Array or typeof(value) >= TYPE_PACKED_BYTE_ARRAY:
		var list: Array = []
		for entry: Variant in value:
			list.append(_to_json(entry, depth + 1))
		return list
	return str(value)


func _object_to_json(object: Object, depth: int) -> Variant:
	if object == null:
		return null
	if object is Node and depth > 0:
		return str(object.get_path()) if object.is_inside_tree() else str(object)
	var fields := {}
	for property in object.get_property_list():
		if property.usage & PROPERTY_USAGE_SCRIPT_VARIABLE:
			var hidden := _is_secret(property.name)
			fields[property.name] = "[hidden]" if hidden else _to_json(object.get(property.name), depth + 1)
	return fields if not fields.is_empty() else str(object)


func _is_secret(field: String) -> bool:
	return SECRET_WORDS.any(func(word: String) -> bool: return field.to_lower().contains(word))

#endregion

#region Playing

func _play_input(events: Array) -> Dictionary:
	var start := Time.get_ticks_msec()
	for event: Dictionary in events:
		match event.type:
			"wait":
				await get_tree().create_timer(float(event.ms) / 1000.0, true, false, true).timeout
			"until":
				var left := start + float(event.ms) - Time.get_ticks_msec()
				if left <= 0:
					continue
				# Timers end after the nodes ran; the await below puts the next event before them, or is_action_just_pressed would miss it.
				await get_tree().create_timer(left / 1000.0, true, false, true).timeout
			"move":
				_move(Vector2(event.x, event.y))
			"move_by":
				_move(_pointer + Vector2(event.dx, event.dy))
			"pad_button":
				_press_pad(event)
			"pad_axis":
				_push_axis(event)
			"down", "up":
				_press_button(BUTTONS[event.get("button", "left")], event.type == "down", event.get("double", false))
			"wheel":
				_scroll(event)
			"key":
				_press_key(event)
			"text":
				_type(str(event.text))
			"touch":
				_touch(event)
		Input.flush_buffered_events()
		await get_tree().process_frame
	var hovered := get_tree().root.gui_get_hovered_control()
	var fired := _fired.keys()
	_fired.clear()
	return {"hovered": str(hovered.get_path()) if hovered else "", "actions": fired}


func _plug(device: int, connected: bool) -> void:
	if _plugged.get(device, false) != connected:
		_plugged[device] = connected
		Input.joy_connection_changed.emit(device, connected)


func _press_pad(request: Dictionary) -> void:
	_plug(int(request.device), true)
	var event := InputEventJoypadButton.new()
	event.device = int(request.device)
	event.button_index = PAD_BUTTONS[request.button]
	event.pressed = request.down
	event.pressure = 1.0 if request.down else 0.0
	Input.parse_input_event(event)


func _push_axis(request: Dictionary) -> void:
	_plug(int(request.device), true)
	var event := InputEventJoypadMotion.new()
	event.device = int(request.device)
	event.axis = PAD_AXES[request.axis]
	event.axis_value = request.value
	Input.parse_input_event(event)


# Time stops with time_scale, not with a pause, so the pause menu of the game still works.
func _set_pace(args: Dictionary) -> void:
	if args.running:
		Engine.time_scale = args.get("speed", _running_scale)
	elif Engine.time_scale > 0:
		_running_scale = Engine.time_scale
		Engine.time_scale = 0.0


func _list_actions() -> Dictionary:
	var actions: Array[Dictionary] = []
	var conflicts: Array[String] = []
	var names := InputMap.get_actions().filter(func(action: StringName) -> bool: return not action.begins_with("ui_"))
	for action: StringName in names:
		var bindings: Array[String] = []
		for event in InputMap.action_get_events(action):
			bindings.append(event.as_text())
			for other: StringName in names:
				if other > action and InputMap.action_has_event(other, event):
					conflicts.append("%s is both %s and %s" % [event.as_text(), action, other])
		actions.append({"action": action, "bindings": bindings, "pressed": Input.is_action_pressed(action), "strength": Input.get_action_strength(action)})
	return {"actions": actions, "conflicts": conflicts}


func _move(to: Vector2) -> void:
	var event := InputEventMouseMotion.new()
	event.position = to
	event.global_position = to
	event.relative = to - _pointer
	event.screen_relative = event.relative
	event.button_mask = _held_buttons
	_add_modifiers(event)
	_pointer = to
	Input.parse_input_event(event)


func _press_button(button: MouseButton, pressed: bool, double_click := false) -> void:
	var mask := 1 << (button - 1)
	_held_buttons = _held_buttons | mask if pressed else _held_buttons & ~mask
	var event := InputEventMouseButton.new()
	event.button_index = button
	event.pressed = pressed
	event.double_click = double_click
	event.position = _pointer
	event.global_position = _pointer
	event.button_mask = _held_buttons
	_add_modifiers(event)
	Input.parse_input_event(event)


func _scroll(event: Dictionary) -> void:
	var button := MOUSE_BUTTON_WHEEL_DOWN if event.get("dy", 0) > 0 else MOUSE_BUTTON_WHEEL_UP
	if event.get("dx", 0):
		button = MOUSE_BUTTON_WHEEL_RIGHT if event.dx > 0 else MOUSE_BUTTON_WHEEL_LEFT
	_press_button(button, true)
	_press_button(button, false)


func _press_key(request: Dictionary) -> void:
	var code := OS.find_keycode_from_string(request.key)
	if request.down:
		_held_keys[code] = true
	else:
		_held_keys.erase(code)
	var event := InputEventKey.new()
	event.keycode = code
	event.physical_keycode = code
	event.key_label = code
	event.pressed = request.down
	var has_command := KEY_CTRL in _held_keys or KEY_META in _held_keys
	if request.down and code >= KEY_SPACE and code <= KEY_ASCIITILDE and not has_command:
		var typed := String.chr(code)
		event.unicode = (typed if KEY_SHIFT in _held_keys else typed.to_lower()).unicode_at(0)
	_add_modifiers(event)
	Input.parse_input_event(event)


func _type(text: String) -> void:
	for character in text:
		for pressed: bool in [true, false]:
			var event := InputEventKey.new()
			event.keycode = OS.find_keycode_from_string(character.to_upper())
			event.unicode = character.unicode_at(0) if pressed else 0
			event.pressed = pressed
			Input.parse_input_event(event)


func _touch(request: Dictionary) -> void:
	var at := Vector2(request.x, request.y)
	var index := int(request.get("finger", 0))
	if request.phase == "move":
		var drag := InputEventScreenDrag.new()
		drag.index = index
		drag.position = at
		drag.relative = at - _touches.get(index, at)
		drag.screen_relative = drag.relative
		_touches[index] = at
		Input.parse_input_event(drag)
		return
	var touch := InputEventScreenTouch.new()
	touch.index = index
	touch.position = at
	touch.pressed = request.phase == "down"
	_touches[index] = at
	Input.parse_input_event(touch)


func _add_modifiers(event: InputEventWithModifiers) -> void:
	event.shift_pressed = KEY_SHIFT in _held_keys
	event.ctrl_pressed = KEY_CTRL in _held_keys
	event.alt_pressed = KEY_ALT in _held_keys
	event.meta_pressed = KEY_META in _held_keys

#endregion
