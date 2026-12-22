import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
import { jsx } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { computeLineChartYScale, MultiSeriesLineChart } from "./multi-series-line-chart";

Object.assign(globalThis, { React });

describe("MultiSeriesLineChart y-axis scale", () => {
  it("uses whole-number ticks with a nice max divisible by gridTicks and plots points accurately", () => {
    const scale = computeLineChartYScale([51, 12, 5, 0], { gridTicks: 4, wholeNumbers: true });
    assert.equal(scale.minY, 0);
    assert.equal(scale.maxY, 60);
    assert.equal(scale.maxY % 4, 0);
    assert.deepEqual(scale.ticks, [60, 45, 30, 15, 0]);

    const smallScale = computeLineChartYScale([2, 0], { gridTicks: 4, wholeNumbers: true });
    assert.deepEqual(smallScale.ticks, [4, 3, 2, 1, 0]);

    // height=420, top=20, bottom=40 => plotHeight=360
    // maxY=60 => value=30 must sit at y=20 + 180 = 200; value=51 must sit at y=20 + 360*(1 - 51/60) = 74
    const svg = renderToStaticMarkup(
      jsx(MultiSeriesLineChart, {
        labels: ["ต.ค.", "พ.ย."],
        series: [{ id: "screened", label: "ประเมิน", color: "#60a5fa", values: [30, 51] }],
        height: 420,
        wholeNumberYAxis: true,
      })
    );

    assert.doesNotMatch(svg, /38\.3|25\.5/);
    assert.match(svg, />60<\/text>/);
    assert.match(svg, />45<\/text>/);
    assert.match(svg, />30<\/text>/);
    assert.match(svg, />15<\/text>/);
    assert.match(svg, /y1="200"[^>]*>[\s\S]*?>30<\/text>/);
    assert.match(svg, /<circle[^>]*cy="200"/);
    assert.match(svg, /<circle[^>]*cy="74"/);
  });

  it("leaves average and percentage charts unchanged when wholeNumberYAxis is false", () => {
    const avgScale = computeLineChartYScale([51, 12], { gridTicks: 4, wholeNumbers: false });
    assert.equal(avgScale.maxY, 51);
    assert.deepEqual(avgScale.ticks, [51, 38.3, 25.5, 12.8, 0]);

    const percentScale = computeLineChartYScale([82.3, 64.1], { gridTicks: 4 });
    assert.equal(percentScale.maxY, 82.3);
    assert.equal(percentScale.ticks[0], 82.3);
  });
});
