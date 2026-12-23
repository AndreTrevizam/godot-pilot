extends Node2D

const SPEED := 180.0
const DASH_DISTANCE := 130.0
const DASH_COOLDOWN := 2.0
const REACH := 70.0
const FIELD := Rect2(30, 70, 900, 440)

var health := 3
var cooldown := 0.0
var facing := Vector2.RIGHT


func _process(delta: float) -> void:
	cooldown = maxf(0.0, cooldown - delta)
	var direction := Input.get_vector("move_left", "move_right", "move_up", "move_down")
	if direction:
		facing = direction.normalized()
	position += direction * SPEED * delta
	if Input.is_action_just_pressed("dash") and cooldown == 0.0:
		position += facing * DASH_DISTANCE
		cooldown = DASH_COOLDOWN
	position = position.clamp(FIELD.position, FIELD.end)
