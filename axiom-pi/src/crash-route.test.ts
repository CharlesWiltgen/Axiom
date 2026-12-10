import { describe, it, expect } from "vitest";
import { classifyCrashPath, crashFileHint, inputPath } from "./crash-route.ts";

describe("classifyCrashPath", () => {
  it("classifies each crash-path shape", () => {
    expect([
      classifyCrashPath("/x/a.ips"),
      classifyCrashPath("/x/a.crash"),
      classifyCrashPath("/x/Foo.xccrashpoint"),
      classifyCrashPath("/x/Foo.xccrashpoint/Logs/a.crash"),
      classifyCrashPath("/x/Foo.xccrashpoint/Info.plist"),
      classifyCrashPath("/x/main.swift"),
    ]).toEqual([
      "ips", "crash_text", "xccrashpoint_bundle_root",
      "xccrashpoint_inner_crash", "xccrashpoint_inner_other", "",
    ]);
  });

  it("matches crash extensions case-insensitively", () => {
    expect([
      classifyCrashPath("/x/a.IPS"),
      classifyCrashPath("/x/a.Crash"),
      classifyCrashPath("/x/Foo.XCCrashPoint"),
      classifyCrashPath("/x/Foo.XCCrashPoint/Logs/a.CRASH"),
      classifyCrashPath("/x/Foo.xcCrashpoint/Info.plist"),
    ]).toEqual([
      "ips", "crash_text", "xccrashpoint_bundle_root",
      "xccrashpoint_inner_crash", "xccrashpoint_inner_other",
    ]);
  });
});

describe("crashFileHint", () => {
  it("names axsym and echoes the path for a crash file", () => {
    const hint = crashFileHint("/tmp/foo.ips");
    expect(hint).toContain("axsym crash");
    expect(hint).toContain("/tmp/foo.ips");
  });

  it("keeps the original case of the path", () => {
    expect(crashFileHint("/Volumes/Data/Crashes/MyApp.IPS")).toContain("/Volumes/Data/Crashes/MyApp.IPS");
  });

  it("is null for a non-crash path", () => {
    expect(crashFileHint("/tmp/main.swift")).toBeNull();
  });
});

describe("inputPath", () => {
  it("reads either path or filePath, else undefined", () => {
    expect(inputPath({ path: "/a" })).toBe("/a");
    expect(inputPath({ filePath: "/b" })).toBe("/b");
    expect(inputPath({})).toBeUndefined();
    expect(inputPath(null)).toBeUndefined();
  });
});
