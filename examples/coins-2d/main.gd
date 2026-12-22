extends Node2D

const SPEED := 200.0

var score := 0
var zoom := 1.0
var _fingers: Dictionary[int, Vector2] = {}

@onready var player: Polygon2D = $Player
@onready var coin: Polygon2D = $Coin
@onready var score_label: Label = $UI/Score


func _ready() -> void:
	for i in 20:
		var button := Button.new()
		button.text = "Level %d" % (i + 1)
		button.mouse_filter = Control.MOUSE_FILTER_PASS
		button.pressed.connect(func() -> void: $UI/Chosen.text = "Chosen: %s" % button.text)
		$UI/Scroll/Levels.add_child(button)
	$UI/Name.text_submitted.connect(func(text: String) -> void: $UI/Chosen.text = "Hello, %s" % text)
	$UI/Break.pressed.connect(func() -> void: push_error("Broken on purpose"))


func _process(delta: float) -> void:
	player.position += Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down") * SPEED * delta
	if player.position.distance_to(coin.position) < 24:
		score += 1
		score_label.text = "Score: %d" % score
		coin.position.x = 420.0 if coin.position.x < 300 else 200.0


func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventMouseMotion and event.button_mask & MOUSE_BUTTON_MASK_LEFT:
		player.position += event.relative
	elif event is InputEventScreenTouch:
		if event.pressed:
			_fingers[event.index] = event.position
		else:
			_fingers.erase(event.index)
	elif event is InputEventScreenDrag and _fingers.size() == 2:
		var before := _finger_distance()
		_fingers[event.index] = event.position
		zoom *= _finger_distance() / before


func _finger_distance() -> float:
	var points := _fingers.values()
	return points[0].distance_to(points[1])
