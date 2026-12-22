extends Node3D

func _ready() -> void:
	var camera := Camera3D.new()
	add_child(camera)
	camera.look_at_from_position(Vector3(5, 4.5, 6.5), Vector3(0, 0.9, 0))
	camera.fov = 40
	var sun := DirectionalLight3D.new()
	sun.shadow_enabled = true
	sun.rotation_degrees = Vector3(-50, 30, 0)
	add_child(sun)
	var world := WorldEnvironment.new()
	world.environment = Environment.new()
	world.environment.background_mode = Environment.BG_COLOR
	world.environment.background_color = Color("cfe6f5")
	world.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	world.environment.ambient_light_color = Color("e6edf4")
	world.environment.ambient_light_energy = 0.5
	add_child(world)
	add_box(Vector3(4, 0.2, 4), Vector3(0, -0.1, 0), Color("d8b88f"))
	add_box(Vector3(4, 2.6, 0.15), Vector3(0, 1.3, -2), Color("f3e6d0"))
	add_box(Vector3(0.15, 2.6, 4), Vector3(-2, 1.3, 0), Color("f3e6d0"))
	var x := -1.2
	for id: String in ["sofa", "mesa-centro", "planta-grande", "luminaria-chao"]:
		var model: Node3D = load("res://%s.glb" % id).instantiate()
		model.position = Vector3(x, 0, x * 0.5)
		x += 0.9
		add_child(model)
	for i in 6:
		var lamp := OmniLight3D.new()
		lamp.position = Vector3(i * 0.5 - 1.2, 1.5, 0.5)
		lamp.light_color = Color("ffd9a0")
		lamp.light_energy = 0.2
		add_child(lamp)
	var button := Button.new()
	button.text = "Catálogo"
	button.position = Vector2(20, 20)
	add_child(button)

func add_box(size: Vector3, at: Vector3, color: Color) -> void:
	var node := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = size
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	mesh.material = material
	node.mesh = mesh
	node.position = at
	add_child(node)
