const RED = "#E50920";

export class DrawingCanvas {
  constructor(canvas, onChange = () => {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: true });
    this.onChange = onChange;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.color = RED;
    this.size = 6;
    this.tool = "pen";
    this.strokes = [];
    this.redoStack = [];
    this.activeStroke = null;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(rect.width * dpr);
    const height = Math.round(rect.height * dpr);
    this.width = rect.width;
    this.height = rect.height;
    this.dpr = dpr;

    if (this.canvas.width === width && this.canvas.height === height) return;

    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }

  setTool(tool) {
    this.tool = tool;
  }

  setColor(color) {
    this.color = color.toUpperCase();
  }

  setSize(size) {
    this.size = Number(size);
  }

  beginStroke(x, y) {
    if (!this.width || !this.height) return;

    this.finishStroke();
    this.activeStroke = {
      color: this.color,
      size: this.size,
      tool: this.tool,
      points: [{ x: x / this.width, y: y / this.height }],
    };
    this.strokes.push(this.activeStroke);
    this.redoStack = [];
    this.drawSegment(this.activeStroke, this.activeStroke.points[0], this.activeStroke.points[0]);
    this.onChange();
  }

  moveStroke(x, y) {
    if (!this.activeStroke || !this.width || !this.height) return;

    const previous = this.activeStroke.points.at(-1);
    const next = { x: x / this.width, y: y / this.height };
    const distance = Math.hypot((next.x - previous.x) * this.width, (next.y - previous.y) * this.height);
    if (distance < 0.45) return;

    this.activeStroke.points.push(next);
    this.drawSegment(this.activeStroke, previous, next);
  }

  finishStroke() {
    if (!this.activeStroke) return;
    this.activeStroke = null;
    this.onChange();
  }

  undo() {
    if (!this.strokes.length) return false;
    this.activeStroke = null;
    this.redoStack.push(this.strokes.pop());
    this.redraw();
    this.onChange();
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    this.activeStroke = null;
    this.strokes.push(this.redoStack.pop());
    this.redraw();
    this.onChange();
    return true;
  }

  clear() {
    if (!this.strokes.length) return false;
    this.activeStroke = null;
    this.strokes = [];
    this.redoStack = [];
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.onChange();
    return true;
  }

  get isEmpty() {
    return this.strokes.length === 0;
  }

  get canUndo() {
    return this.strokes.length > 0;
  }

  get canRedo() {
    return this.redoStack.length > 0;
  }

  drawSegment(stroke, from, to) {
    const ctx = this.ctx;
    const startX = from.x * this.width;
    const startY = from.y * this.height;
    const endX = to.x * this.width;
    const endY = to.y * this.height;
    const isDot = startX === endX && startY === endY;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (stroke.tool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "#000000";
      ctx.fillStyle = "#000000";
      ctx.lineWidth = stroke.size * 2.2;
      ctx.beginPath();
      if (isDot) {
        ctx.arc(endX, endY, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    if (stroke.color === RED) {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = "rgba(229, 9, 32, 0.34)";
      ctx.shadowColor = RED;
      ctx.shadowBlur = stroke.size * 2.2;
      ctx.lineWidth = stroke.size * 2.15;
      ctx.beginPath();
      if (isDot) {
        ctx.arc(endX, endY, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(229, 9, 32, 0.25)";
        ctx.fill();
      } else {
        ctx.moveTo(startX, startY);
        ctx.lineTo(endX, endY);
        ctx.stroke();
      }
    }

    ctx.shadowBlur = 0;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.beginPath();
    if (isDot) {
      ctx.arc(endX, endY, Math.max(stroke.size / 2, 0.5), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(startX, startY);
      ctx.lineTo(endX, endY);
      ctx.stroke();
    }
    ctx.restore();
  }

  redraw() {
    this.ctx.clearRect(0, 0, this.width, this.height);
    for (const stroke of this.strokes) {
      if (stroke.points.length === 1) {
        this.drawSegment(stroke, stroke.points[0], stroke.points[0]);
        continue;
      }
      for (let index = 1; index < stroke.points.length; index += 1) {
        this.drawSegment(stroke, stroke.points[index - 1], stroke.points[index]);
      }
    }
  }

  toBlob() {
    return new Promise((resolve, reject) => {
      const output = document.createElement("canvas");
      output.width = this.canvas.width;
      output.height = this.canvas.height;
      const ctx = output.getContext("2d");
      ctx.fillStyle = "#050505";
      ctx.fillRect(0, 0, output.width, output.height);
      ctx.drawImage(this.canvas, 0, 0);
      output.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Unable to export the canvas."));
      }, "image/png");
    });
  }
}
