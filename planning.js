"use strict";

const memberFileType = "meet-time-plus/member/1";
const memberKeyPattern = /^[a-f0-9]{32}$/;

function newMemberKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function createMemberFile(member, week) {
  return JSON.stringify({
    format: memberFileType, week, key: member.shareKey, name: member.name,
    busy: member.periods.map(({ day, start, end }) => [day, start, end])
  }, null, 2);
}

function readMemberFile(text, expectedWeek) {
  let file;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("文件中的 JSON 无法读取。");
  }
  if (file?.format !== memberFileType || typeof file.key !== "string" || !memberKeyPattern.test(file.key) ||
      typeof file.name !== "string" || !file.name.trim() || file.name.trim().length > 16 || !Array.isArray(file.busy)) {
    throw new Error("请选择由进阶版导出的成员日程文件。");
  }
  if (file.week !== expectedWeek) throw new Error(`该文件属于 ${String(file.week).slice(0, 20)} 开始的一周，请核对计划周。`);
  const periods = file.busy.map((entry) => {
    if (!Array.isArray(entry) || entry.length !== 3 || !entry.every(Number.isInteger)) {
      throw new Error("成员文件的时段格式有误。");
    }
    const [day, start, end] = entry;
    if (day < 0 || day > 6 || start < 0 || end > 1439 || start >= end) {
      throw new Error("成员文件中有无效的时间。");
    }
    return { day, start, end, label: "" };
  });
  const unique = new Map(periods.map((period) => [`${period.day}/${period.start}/${period.end}`, period]));
  return { name: file.name.trim(), shareKey: file.key, periods: [...unique.values()], ready: true };
}

function rankOpenSlots(windows, duration, order) {
  const ranked = [...windows];
  if (order === "roomy") {
    ranked.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.day - b.day || a.start - b.start);
  }
  return ranked.slice(0, 3).map((window) => {
    const remaining = window.end - window.start - duration;
    const start = order === "roomy" ? window.start + Math.floor(remaining / 2) : window.start;
    return {
      day: window.day, date: window.date, start, end: start + duration,
      before: start - window.start, after: window.end - start - duration, conflicts: []
    };
  });
}

function rankPartialSlots(members, preferences, dates) {
  const from = toMinutes(preferences.start);
  const to = toMinutes(preferences.end);
  const length = preferences.duration;
  const proposals = [];
  if (members.length < 2 || to - from < length) return proposals;

  for (let day = 0; day < (preferences.weekend ? 7 : 5); day++) {
    const schedules = members.map((member) => ({
      id: member.id, name: member.name, periods: mergeRanges(member.periods.filter((period) => period.day === day))
    }));
    // Attendance can improve only when a busy period ends. Check that boundary and the search start.
    const starts = new Set([from]);
    for (const { periods } of schedules) {
      for (const period of periods) {
        if (period.end >= from && period.end + length <= to) starts.add(period.end);
      }
    }
    const shown = new Set();
    for (const start of [...starts].sort((a, b) => a - b)) {
      const end = start + length;
      const busy = schedules.filter(({ periods }) => periods.some((period) => start < period.end && end > period.start));
      if (busy.length === members.length) continue;
      const attendance = JSON.stringify(busy.map(({ id }) => id));
      if (shown.has(attendance)) continue;
      shown.add(attendance);
      proposals.push({ day, date: dates[day], start, end, conflicts: busy.map(({ name }) => name) });
    }
  }
  return proposals.sort((a, b) => a.conflicts.length - b.conflicts.length || a.day - b.day || a.start - b.start).slice(0, 3);
}

function calendarTimestamp(date) {
  return date.toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function calendarText(text) {
  return text.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&");
}

function foldCalendarLine(line) {
  const encoder = new TextEncoder();
  let result = "";
  let size = 0;
  for (const character of line) {
    const byteLength = encoder.encode(character).length;
    if (size + byteLength > 75) {
      result += "\r\n ";
      size = 1;
    }
    result += character;
    size += byteLength;
  }
  return result;
}

function eventStart(date, minute) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(minute / 60), minute % 60);
}

function meetingCalendar(meeting, title, location) {
  const fields = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Meet Time Plus//Group Meeting//ZH-CN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${meeting.uid}@meet-time-plus.local`, `DTSTAMP:${calendarTimestamp(meeting.created)}`,
    `DTSTART:${calendarTimestamp(eventStart(meeting.date, meeting.start))}`,
    `DTEND:${calendarTimestamp(eventStart(meeting.date, meeting.end))}`,
    `SUMMARY:${calendarText(title)}`,
    `DESCRIPTION:${calendarText("参与成员：" + meeting.names.join("、"))}`
  ];
  if (location) fields.push(`LOCATION:${calendarText(location)}`);
  fields.push("END:VEVENT", "END:VCALENDAR", "");
  return fields.map(foldCalendarLine).join("\r\n");
}

function downloadFile(content, type, name) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
