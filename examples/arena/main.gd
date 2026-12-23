extends Node2D

const ENEMY_SPEED := 90.0

var enemy_health := 3
var _waiting_action := &""
var _waiting_pad := false

@onready var player: Node2D = $Player
@onready var enemy: Node2D = $Enemy
@onready var settings: Control = $UI/Settings
@onready var rows: GridContainer = $UI/Settings/Rows


func _ready() -> void:
	for action in Controls.REMAPPABLE:
		var title := Label.new()
		title.text = action.capitalize()
		rows.add_child(title)
		for is_pad: bool in [false, true]:
			var button := Button.new()
			button.name = "%s%s" % [action.capitalize(), "Pad" if is_pad else "Key"]
			button.custom_minimum_size.x = 260
			button.pressed.connect(_listen.bind(action, is_pad))
			rows.add_child(button)
	_show_bindings()


func _process(delta: float) -> void:
	if get_tree().paused:
		return
	$UI/Status.text = "Health %d   Enemy %d   Dash %s" % [player.health, enemy_health, "ready" if player.cooldown == 0.0 else "%.1f" % player.cooldown]
	if enemy_health == 0 or player.health == 0:
		$UI/Result.text = "Victory" if enemy_health == 0 else "Defeat"
		return
	enemy.position = enemy.position.move_toward(player.position, ENEMY_SPEED * delta)
	var distance := enemy.position.distance_to(player.position)
	if Input.is_action_just_pressed("attack") and distance < player.REACH:
		enemy_health -= 1
		enemy.position += (enemy.position - player.position).normalized() * 220
		enemy.position = enemy.position.clamp(player.FIELD.position, player.FIELD.end)
	elif distance < 24:
		player.health -= 1
		enemy.position = Vector2(860, 100)


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("pause"):
		settings.visible = not settings.visible
		get_tree().paused = settings.visible
		if settings.visible:
			rows.get_node("AttackKey").grab_focus()


func _input(event: InputEvent) -> void:
	if not _waiting_action or not event.is_pressed() or event.is_echo():
		return
	if event is InputEventJoypadButton if _waiting_pad else event is InputEventKey:
		get_viewport().set_input_as_handled()
		var user := Controls.action_using(event)
		if user and user != _waiting_action:
			$UI/Settings/Notice.text = "Already used by %s" % user.capitalize()
		else:
			Controls.replace(_waiting_action, event)
			Controls.save()
			$UI/Settings/Notice.text = "Saved"
		_waiting_action = &""
		_show_bindings()


func _listen(action: StringName, is_pad: bool) -> void:
	_waiting_action = action
	_waiting_pad = is_pad
	$UI/Settings/Notice.text = "Press a %s for %s" % ["button" if is_pad else "key", action.capitalize()]


func _show_bindings() -> void:
	for action in Controls.REMAPPABLE:
		for is_pad: bool in [false, true]:
			var button: Button = rows.get_node("%s%s" % [action.capitalize(), "Pad" if is_pad else "Key"])
			button.text = Controls.binding(action, is_pad).as_text().get_slice(" (", 0)
