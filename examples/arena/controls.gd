extends Node
## Loads, changes and saves what each action is bound to.

const FILE := "user://controls.cfg"
const REMAPPABLE: Array[StringName] = [&"attack", &"dash"]


func _ready() -> void:
	var saved := ConfigFile.new()
	if saved.load(FILE) == OK:
		for action in REMAPPABLE:
			for event: InputEvent in saved.get_value("controls", action, []):
				replace(action, event)


func binding(action: StringName, is_pad: bool) -> InputEvent:
	for event in InputMap.action_get_events(action):
		if is_pad == (event is InputEventJoypadButton):
			return event
	return null


func action_using(event: InputEvent) -> StringName:
	for action in InputMap.get_actions():
		if not action.begins_with("ui_") and InputMap.action_has_event(action, event):
			return action
	return &""


func replace(action: StringName, event: InputEvent) -> void:
	event.device = -1
	var old := binding(action, event is InputEventJoypadButton)
	if old:
		InputMap.action_erase_event(action, old)
	InputMap.action_add_event(action, event)


func save() -> void:
	var file := ConfigFile.new()
	for action in REMAPPABLE:
		file.set_value("controls", action, InputMap.action_get_events(action))
	file.save(FILE)
