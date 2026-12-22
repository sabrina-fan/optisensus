from manim import BLUE, ORANGE, Circle, Create, Scene, Square, Transform


class ShapeShift(Scene):
    def construct(self):
        circle = Circle(color=BLUE, fill_opacity=0.5)
        square = Square(color=ORANGE, fill_opacity=0.5)
        self.play(Create(circle), run_time=0.6)
        self.play(Transform(circle, square), run_time=0.8)
        self.wait(0.3)
