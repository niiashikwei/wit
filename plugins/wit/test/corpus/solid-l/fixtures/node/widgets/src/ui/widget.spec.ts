import { strict as assert } from "node:assert";
import { Widget } from "./widget";

class StubWidget extends Widget {
  render(): string {
    return "";
  }

  focus(): void {}

  dispose(): void {
    throw new Error("not implemented");
  }
}

it("renders nothing for a stub", () => {
  assert.equal(new StubWidget(document.createElement("div")).render(), "");
});
