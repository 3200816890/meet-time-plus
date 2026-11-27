"use strict";

const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const lessonTimes = [
  ["08:00", "09:40"],
  ["10:10", "11:50"],
  ["14:00", "15:40"],
  ["16:10", "17:50"],
  ["18:30", "20:05"]
];
const defaultPreferences = { start: "09:00", end: "21:00", duration: 60, weekend: false };

function toMinutes(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return NaN;
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function toTime(minutes) {
  const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
  const remainder = String(minutes % 60).padStart(2, "0");
  return `${hours}:${remainder}`;
}

function datesFromMonday(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  const picked = new Date(year, month - 1, day, 12);
  const offset = (picked.getDay() + 6) % 7;
  return weekdays.map((_, index) => new Date(year, month - 1, day - offset + index, 12));
}

function localDateString(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function shortDate(date) {
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function mondayOf(dateString) {
  return localDateString(datesFromMonday(dateString)[0]);
}

function mergeRanges(ranges) {
  const merged = [];
  for (const range of [...ranges].sort((first, second) => first.start - second.start)) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function freeRanges(busy, start, end, minimum) {
  const results = [];
  let cursor = start;
  for (const range of busy) {
    if (range.start - cursor >= minimum) {
      results.push({ start: cursor, end: range.start });
    }
    cursor = range.end;
  }
  if (end - cursor >= minimum) {
    results.push({ start: cursor, end });
  }
  return results;
}

function computeWeek(members, preferences) {
  const start = toMinutes(preferences.start);
  const end = toMinutes(preferences.end);
  const dates = weekdays.slice(0, preferences.weekend ? 7 : 5);
  const ready = members.length > 0 && members.every((member) => member.ready);
  const allPeriods = members.flatMap((member) => member.periods);

  return dates.map((_, day) => {
    const withinWindow = allPeriods
      .filter((period) => period.day === day && period.start < end && period.end > start)
      .map((period) => ({ start: Math.max(start, period.start), end: Math.min(end, period.end) }));
    const busy = mergeRanges(withinWindow);
    return { day, busy, free: ready ? freeRanges(busy, start, end, preferences.duration) : [] };
  });
}

function readCourseFile(fileText) {
  const rows = JSON.parse(fileText.replace(/^\uFEFF/, ""));
  if (!Array.isArray(rows) || rows.length === 0 || rows.some((row) => (
    !Array.isArray(row) || !Number.isInteger(row[0]) || row[0] < 0 || row[0] > 4 ||
    !Number.isInteger(row[1]) || !lessonTimes[row[1]] || typeof row[2] !== "string" ||
    (row.length >= 7 && typeof row[6] !== "boolean")
  ))) {
    throw new Error("请选择第一份 Web 作业中的 courses.json 课表文件。");
  }

  const periods = rows.filter((row) => row[6] !== true).map(([day, slot, label]) => {
    const [start, end] = lessonTimes[slot].map(toMinutes);
    return { day, start, end, label: label.trim().slice(0, 40) };
  });
  return { periods, skipped: rows.length - periods.length };
}
