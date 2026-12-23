/** The tool to look at the machine. What does not change is already in the instructions. */

import type { Device } from "../device/device.ts";
import type { Tool } from "./tool.ts";

export const deviceTools = (device: Device): Tool[] => [{
  name: "device_status",
  description:
    "Only when asked about the machine you run on or the time. It tells the time, memory available, models in memory and the biggest that fits, disk, battery, and how full this conversation is.",
  parameters: {},
  required: [],
  timeout: 10_000,
  run: async (_, { talk }) => ({ text: await device.report(talk()) }),
}];
