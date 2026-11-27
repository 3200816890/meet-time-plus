(() => {
  "use strict";

  const storageKey = "meet-time-plus.plan.v2";
  const durations = [30, 45, 60, 90, 120];
  const element = (id) => document.getElementById(id);
  const memberList = element("member-list");
  const slotList = element("slot-list");
  const resultList = element("result-list");
  const weekInput = element("week-date");
  const rangeStart = element("range-start");
  const rangeEnd = element("range-end");
  const minimumLength = element("minimum-length");
  const weekendInput = element("include-weekend");
  const memberDialog = element("member-dialog");
  const slotDialog = element("slot-dialog");
  const removeDialog = element("remove-dialog");
  const copyDialog = element("copy-dialog");
  const fileInput = element("course-file");
  const copyStatus = element("copy-status");

  let userPlan = loadPlan();
  let plan = userPlan;
  let demo = false;
  let storageAvailable = true;
  let validRange = true;
  let selectedId = plan.members[0]?.id;
  let memberBeingEdited = null;
  let periodBeingEdited = null;
  let importTarget = null;
  let importMessage = null;
  let matches = [];
  let nextMemberNumber = 0;
  let candidates = [];
  let conflictDemo = false;
  let exchangeRequest = 0;
  let memberReview = null;
  let selectedMeeting = null;
  const exchangeDialog = element("exchange-dialog");
  const meetingDialog = element("meeting-dialog");
  const meetingForm = element("meeting-form");

  function emptyPlan() {
    return {
      week: mondayOf(localDateString(new Date())),
      preferences: { ...defaultPreferences },
      members: [{ id: "self", name: "我", ready: false, periods: [] }]
    };
  }

  function isPeriod(period) {
    return period && Number.isInteger(period.day) && period.day >= 0 && period.day < 7 &&
      Number.isInteger(period.start) && Number.isInteger(period.end) &&
      period.start >= 0 && period.end <= 1439 && period.start < period.end;
  }

  function loadPlan() {
    const fallback = emptyPlan();
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey));
      if (!stored || !Array.isArray(stored.members)) return fallback;

      const prefs = stored.preferences;
      const week = typeof stored.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(stored.week) &&
        localDateString(new Date(`${stored.week}T12:00:00`)) === stored.week
        ? mondayOf(stored.week)
        : fallback.week;
      const preferences = prefs && toMinutes(prefs.start) < toMinutes(prefs.end) && durations.includes(prefs.duration)
        ? { start: prefs.start, end: prefs.end, duration: prefs.duration, weekend: prefs.weekend === true }
        : fallback.preferences;
      const members = stored.members.filter((member) => (
        member && typeof member.id === "string" && /^[\w-]+$/.test(member.id) &&
        typeof member.name === "string" && member.name.trim()
      )).map((member) => ({
        id: member.id,
        name: member.name.trim().slice(0, 16),
        shareKey: typeof member.shareKey === "string" && memberKeyPattern.test(member.shareKey) ? member.shareKey : undefined,
        ready: member.ready === true,
        periods: Array.isArray(member.periods)
          ? member.periods.filter(isPeriod).map((period) => ({
            day: period.day,
            start: period.start,
            end: period.end,
            label: typeof period.label === "string" ? period.label.slice(0, 40) : ""
          }))
          : []
      }));
      return { week, preferences, members: [...new Map(members.map((member) => [member.id, member])).values()] };
    } catch {
      return fallback;
    }
  }

  function makeDemo() {
    const makeMember = (id, name, rows) => ({
      id, name, ready: true,
      periods: rows.map(([day, start, end, label]) => ({
        day, start: toMinutes(start), end: toMinutes(end), label
      }))
    });
    return {
      week: mondayOf(localDateString(new Date())),
      preferences: { ...defaultPreferences },
      members: [
        makeMember("demo-self", "我", [
          [0, "09:00", "11:40", "专业课"], [1, "14:00", "16:10", "实验课"],
          [2, "09:00", "12:00", "专业课"], [3, "14:00", "17:45", "课程设计"], [4, "09:00", "12:00", "专业课"]
        ]),
        makeMember("demo-a", "组员 A", [
          [0, "13:30", "16:00", "实验课"], [1, "09:00", "12:00", "专业课"],
          [2, "13:00", "15:00", "课程答疑"], [3, "10:00", "12:00", "专业课"], [4, "13:00", "18:00", "社团活动"]
        ]),
        makeMember("demo-b", "组员 B", [
          [0, "10:30", "12:00", "专业课"], [1, "16:00", "18:00", "社团活动"],
          [2, "10:00", "12:00", "实验课"], [3, "09:00", "10:30", "课程答疑"], [4, "09:30", "11:30", "实验课"]
        ])
      ]
    };
  }

  function savePlan() {
    if (!demo) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(userPlan));
        storageAvailable = true;
      } catch {
        storageAvailable = false;
      }
    }
    renderSaveState();
  }

  function renderSaveState() {
    const state = element("save-state");
    state.dataset.state = storageAvailable || demo ? "normal" : "unavailable";
    state.textContent = demo ? "演示模式" : storageAvailable ? "保存在本机" : "日程仅在本次浏览有效";
  }

  function selectedMember() {
    return plan.members.find((member) => member.id === selectedId);
  }

  function makeFromTemplate(id) {
    return element(id).content.firstElementChild.cloneNode(true);
  }

  function showError(id, message) {
    const target = element(id);
    target.textContent = message;
    target.hidden = !message;
  }

  function formatRange(range) {
    return `${toTime(range.start)}–${toTime(range.end)}`;
  }

  function renderMembers() {
    const rows = plan.members.map((member, index) => {
      const row = makeFromTemplate("member-template");
      const button = row.firstElementChild;
      button.dataset.member = member.id;
      button.setAttribute("aria-pressed", String(member.id === selectedId));
      const avatar = row.querySelector(".avatar");
      avatar.textContent = Array.from(member.name)[0];
      avatar.dataset.tone = index % 4;
      const name = row.querySelector(".member-name");
      name.textContent = member.name;
      name.title = member.name;
      const state = row.querySelector(".member-state");
      state.textContent = member.ready ? "已确认" : "待确认";
      state.dataset.ready = String(member.ready);
      return row;
    });
    memberList.replaceChildren(...rows);
    element("no-members").hidden = rows.length > 0;

    const member = selectedMember();
    element("member-editor").hidden = !member;
    if (!member) return;

    element("editor-title").textContent = `${member.name}的忙碌时段`;
    const ordered = member.periods.map((period, index) => ({ period, index }))
      .sort((first, second) => first.period.day - second.period.day || first.period.start - second.period.start);
    const periods = ordered.map(({ period, index }) => {
      const row = makeFromTemplate("slot-template");
      const text = `${weekdays[period.day]} ${formatRange(period)}`;
      row.querySelector(".slot-range").textContent = text;
      const note = row.querySelector(".slot-note");
      note.hidden = !period.label;
      note.textContent = period.label;
      const edit = row.querySelector(".slot-edit");
      edit.dataset.period = index;
      edit.setAttribute("aria-label", `编辑 ${text}`);
      return row;
    });
    slotList.replaceChildren(...periods);
    element("no-slots").hidden = periods.length > 0;

    const importStatus = element("import-status");
    importStatus.hidden = importMessage?.id !== member.id;
    importStatus.textContent = importStatus.hidden ? "" : importMessage.text;
    importStatus.dataset.kind = importMessage?.kind || "";
    element("confirm-box").dataset.ready = String(member.ready);
    element("confirm-help").textContent = member.ready
      ? `已确认本周日程 · ${member.periods.length} 段忙碌`
      : "填好后请确认。若这一周都方便，可以直接确认。";
    element("confirm-member").hidden = member.ready;
  }

  function renderWeekDate() {
    weekInput.value = plan.week;
    const dates = datesFromMonday(plan.week);
    element("week-range").textContent = `${shortDate(dates[0])} — ${shortDate(dates[6])}`;
  }

  function loadControls() {
    renderWeekDate();
    const prefs = plan.preferences;
    rangeStart.value = prefs.start;
    rangeEnd.value = prefs.end;
    minimumLength.value = prefs.duration;
    weekendInput.checked = prefs.weekend;
    validRange = true;
    rangeStart.removeAttribute("aria-invalid");
    rangeEnd.removeAttribute("aria-invalid");
    showError("range-error", "");
    element("toggle-demo").textContent = demo ? "返回我的日程" : "查看演示";
    element("demo-note").hidden = !demo;
    element("demo-conflict").textContent = conflictDemo ? "恢复标准演示" : "体验冲突场景";
    element("demo-description").textContent = conflictDemo
      ? "冲突场景 · 上午总有人忙，比较谁能参加。"
      : "演示模式 · 三位虚构组员的日程已填好。";
    element("candidate-order").value = "earliest";
    element("exchange-summary").textContent = "";
    renderSaveState();
  }

  function renderTimeline(days, dates) {
    const start = toMinutes(plan.preferences.start);
    const end = toMinutes(plan.preferences.end);
    const span = end - start;
    const tickSteps = span < 60 ? 1 : 4;
    const ticks = Array.from({ length: tickSteps + 1 }, (_, index) => {
      const tick = document.createElement("span");
      tick.className = "axis-tick";
      tick.style.left = `${index * 100 / tickSteps}%`;
      tick.textContent = toTime(Math.round(start + index * span / tickSteps));
      return tick;
    });
    element("axis-values").replaceChildren(...ticks);

    const withDayLabel = days.map(({ day, busy, free }) => {
      const row = makeFromTemplate("timeline-template");
      row.querySelector(".timeline-day strong").textContent = weekdays[day];
      row.querySelector(".timeline-day span").textContent = shortDate(dates[day]);
      const track = row.querySelector(".timeline-track");
      track.style.backgroundSize = `${100 / tickSteps}% 100%`;
      track.setAttribute("aria-label", [
        weekdays[day],
        busy.length ? `忙碌 ${busy.map(formatRange).join("、")}` : "暂无已录入的忙碌时间",
        free.length ? `可约 ${free.map(formatRange).join("、")}` : ""
      ].filter(Boolean).join("，"));

      const segments = [...busy.map((range) => ({ range, kind: "busy" })),
        ...free.map((range) => ({ range, kind: "free" }))];
      for (const { range, kind } of segments) {
        const segment = document.createElement("span");
        segment.className = "timeline-range";
        segment.dataset.kind = kind;
        segment.style.left = `${(range.start - start) * 100 / span}%`;
        segment.style.width = `${(range.end - range.start) * 100 / span}%`;
        segment.title = `${kind === "busy" ? "忙碌" : "可约"} ${formatRange(range)}`;
        track.append(segment);
      }
      return row;
    });
    element("timeline-rows").replaceChildren(...withDayLabel);
  }

  function renderResults() {
    copyStatus.textContent = "";
    const pending = plan.members.filter((member) => !member.ready).length;
    const ready = plan.members.length > 0 && pending === 0;
    const dates = datesFromMonday(plan.week);
    const days = validRange ? computeWeek(plan.members, plan.preferences) : [];
    const timeline = element("weekly-timeline");
    timeline.hidden = !validRange;
    if (validRange) renderTimeline(days, dates);
    matches = days.flatMap(({ day, free }) => free.map((range) => ({ ...range, day, date: dates[day] })));
    renderCandidates(ready && validRange, dates);

    const status = element("match-status");
    status.dataset.ready = String(ready && validRange);
    if (!validRange) {
      status.textContent = "请检查时间";
    } else if (pending) {
      status.textContent = `${pending} 位待确认`;
    } else {
      status.textContent = ready ? `${matches.length} 个空档` : "等待成员";
    }

    element("copy-results").disabled = matches.length === 0;
    resultList.hidden = matches.length === 0;
    element("result-empty").hidden = matches.length > 0;
    const rows = matches.map((range, index) => {
      const row = makeFromTemplate("result-template");
      const day = `${weekdays[range.day]} ${shortDate(range.date)}`;
      row.querySelector(".result-day").textContent = day;
      row.querySelector(".result-time").textContent = formatRange(range);
      row.querySelector(".result-length").textContent = `${range.end - range.start} 分钟`;
      const copy = row.querySelector(".result-copy");
      copy.dataset.match = index;
      copy.setAttribute("aria-label", `复制 ${day} ${formatRange(range)}`);
      return row;
    });
    resultList.replaceChildren(...rows);

    if (!validRange) {
      setResultMessage("调整查找时段", "最晚时间须晚于最早时间。");
    } else if (plan.members.length === 0) {
      setResultMessage("先添加成员", "录入并确认成员日程后，就能开始匹配。");
    } else if (!ready) {
      setResultMessage("确认日程后即可匹配", "请在成员日程中确认每位成员的忙碌时段。");
    } else if (matches.length === 0) {
      setResultMessage("当前范围内没有共同空档", "可以缩短最短时长，扩大查找范围或纳入周末。");
    }
  }

  function setResultMessage(title, description) {
    element("result-title").textContent = title;
    element("result-description").textContent = description;
  }

  function updatePlan() {
    savePlan();
    renderMembers();
    renderResults();
  }

  function focusSelectedMember() {
    const button = memberList.querySelector('[aria-pressed="true"]');
    (button || element("add-member")).focus({ preventScroll: true });
  }

  function openMemberEditor(member) {
    memberBeingEdited = member || null;
    element("member-dialog-title").textContent = member ? "修改昵称" : "添加成员";
    element("member-name").value = member?.name || "";
    showError("name-error", "");
    memberDialog.showModal();
  }

  function openPeriodEditor(index = null) {
    const member = selectedMember();
    if (!member) return;
    periodBeingEdited = index;
    const period = index === null ? null : member.periods[index];
    element("slot-dialog-title").textContent = period ? "编辑忙碌时段" : "添加忙碌时段";
    element("slot-day").value = period?.day ?? 0;
    element("slot-start").value = period ? toTime(period.start) : "10:00";
    element("slot-end").value = period ? toTime(period.end) : "11:00";
    element("slot-label").value = period?.label || "";
    element("delete-slot").hidden = !period;
    showError("slot-error", "");
    slotDialog.showModal();
  }

  function renderCandidates(ready, dates) {
    const order = element("candidate-order");
    order.disabled = !ready || !matches.length;
    candidates = ready
      ? matches.length
        ? rankOpenSlots(matches, plan.preferences.duration, order.value)
        : rankPartialSlots(plan.members, plan.preferences, dates)
      : [];
    const description = element("candidate-description");
    if (!ready) {
      description.textContent = validRange ? "确认组员日程后，这里会列出可以比较的会议时间。" : "调整查找时段后可计算候选。";
    } else if (!matches.length) {
      description.textContent = candidates.length ? "没有全员空档。下面按可到人数列出备选。" : "可扩大查找范围，或缩短会议时长。";
    } else {
      description.textContent = order.value === "roomy" ? "优先较长的空档，把会议尽量放在中间。" : "按日期和开始时间列出全员可参加的候选。";
    }
    const rows = candidates.map((candidate, index) => {
      const row = makeFromTemplate("candidate-template");
      row.querySelector(".candidate-day").textContent = `${weekdays[candidate.day]} · ${shortDate(candidate.date)}`;
      row.querySelector(".candidate-time").textContent = formatRange(candidate);
      const reason = row.querySelector(".candidate-reason");
      const button = row.querySelector(".candidate-select");
      button.dataset.candidate = index;
      button.hidden = candidate.conflicts.length > 0;
      button.setAttribute("aria-label", `安排${weekdays[candidate.day]} ${formatRange(candidate)}的会议`);
      if (candidate.conflicts.length) {
        row.dataset.conflict = "true";
        reason.textContent = `${plan.members.length - candidate.conflicts.length}/${plan.members.length} 人可到 · 冲突：${candidate.conflicts.join("、")}`;
      } else {
        reason.textContent = `全员可到 · 前留 ${candidate.before} 分钟，后留 ${candidate.after} 分钟`;
      }
      return row;
    });
    element("candidate-list").replaceChildren(...rows);
  }

  async function copyText(text, type) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      element("copy-dialog-title").textContent = type;
      const field = element("copy-text");
      field.value = text;
      copyDialog.showModal();
      field.select();
      return false;
    }
  }

  async function copyMatches(items) {
    const dates = datesFromMonday(plan.week);
    const rows = items.map((range) => (
      `${shortDate(range.date)}（${weekdays[range.day]}） ${formatRange(range)}`
    ));
    const text = [`共同空档 ${plan.week.slice(0, 4)}年${shortDate(dates[0])}—${shortDate(dates[6])}`, ...rows].join("\n");
    if (await copyText(text, "复制共同空档")) {
      copyStatus.textContent = `已复制 ${items.length} 个时段，可直接粘贴到小组聊天。`;
    }
  }

  element("toggle-demo").addEventListener("click", () => {
    demo = !demo;
    conflictDemo = false;
    plan = demo ? makeDemo() : userPlan;
    selectedId = plan.members[0]?.id;
    importMessage = null;
    loadControls();
    renderMembers();
    renderResults();
  });

  element("demo-conflict").addEventListener("click", () => {
    conflictDemo = !conflictDemo;
    plan = makeDemo();
    selectedId = plan.members[0].id;
    importMessage = null;
    if (conflictDemo) {
      plan.preferences.end = "12:00";
      plan.members[0].periods = [];
      plan.members[1].periods = Array.from({ length: 5 }, (_, day) => ({ day, start: 540, end: 630, label: "上午课程" }));
      plan.members[2].periods = Array.from({ length: 5 }, (_, day) => ({ day, start: 630, end: 720, label: "实验课" }));
    }
    loadControls();
    updatePlan();
  });

  element("candidate-order").addEventListener("change", renderResults);
  element("candidate-list").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-candidate]");
    if (!button) return;
    const candidate = candidates[Number(button.dataset.candidate)];
    if (!candidate || candidate.conflicts.length) return;
    selectedMeeting = { ...candidate, uid: newMemberKey(), created: new Date(), names: plan.members.map(({ name }) => name) };
    element("meeting-when").textContent = `${localDateString(candidate.date)} ${weekdays[candidate.day]} · ${formatRange(candidate)}（本机时区）`;
    element("meeting-name").value = "小组讨论";
    element("meeting-location").value = "";
    element("meeting-status").textContent = "";
    meetingDialog.showModal();
  });

  meetingForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!selectedMeeting) return;
    const title = element("meeting-name").value.trim();
    if (!title) { element("meeting-status").textContent = "请输入会议名称。"; return; }
    const location = element("meeting-location").value.trim();
    downloadFile(meetingCalendar(selectedMeeting, title, location), "text/calendar;charset=utf-8", "小组会议.ics");
    element("meeting-status").textContent = "日历文件已生成，可以在日历应用中导入。";
  });

  element("copy-meeting").addEventListener("click", async () => {
    if (!selectedMeeting || !meetingForm.reportValidity()) return;
    const title = element("meeting-name").value.trim();
    if (!title) { element("meeting-status").textContent = "请输入会议名称。"; return; }
    const location = element("meeting-location").value.trim();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const message = [
      title, `${localDateString(selectedMeeting.date)} ${weekdays[selectedMeeting.day]} ${formatRange(selectedMeeting)}（${zone}）`,
      location && `地点：${location}`, `参与成员：${selectedMeeting.names.join("、")}`
    ].filter(Boolean).join("\n");
    if (await copyText(message, "复制会议通知")) element("meeting-status").textContent = "会议通知已复制。";
  });

  element("open-exchange").addEventListener("click", () => {
    const member = selectedMember();
    exchangeRequest++;
    memberReview = null;
    element("exchange-review").hidden = true;
    showError("exchange-status", "");
    element("exchange-member").textContent = member
      ? `当前选中：${member.name} · ${member.ready ? "已确认" : "待确认"}`
      : "选择并确认一位成员后可以导出。";
    element("export-member").disabled = !member?.ready;
    element("sample-member").hidden = !demo;
    exchangeDialog.showModal();
  });

  element("export-member").addEventListener("click", () => {
    const member = selectedMember();
    if (!member?.ready) return;
    if (!member.shareKey) {
      member.shareKey = newMemberKey();
      savePlan();
    }
    downloadFile(createMemberFile(member, plan.week), "application/json;charset=utf-8", "成员日程.json");
  });

  element("sample-member").addEventListener("click", () => {
    const sample = {
      name: "组员 C", shareKey: "0000000000000000000000000000000c",
      periods: [{ day: 0, start: 720, end: 810 }, { day: 1, start: 1080, end: 1140 }]
    };
    downloadFile(createMemberFile(sample, plan.week), "application/json;charset=utf-8", "组员C-示例日程.json");
  });

  const memberFile = element("member-file");
  element("import-member").addEventListener("click", () => memberFile.click());
  memberFile.addEventListener("change", async () => {
    const file = memberFile.files[0];
    memberFile.value = "";
    if (!file) return;
    const request = ++exchangeRequest;
    const week = plan.week;
    memberReview = null;
    element("exchange-review").hidden = true;
    showError("exchange-status", "");
    try {
      if (file.size > 512 * 1024) throw new Error("请选择小于 512 KB 的成员日程文件。");
      const member = readMemberFile(await file.text(), week);
      if (request !== exchangeRequest || !exchangeDialog.open || plan.week !== week) return;
      const existing = plan.members.find((item) => item.shareKey === member.shareKey);
      memberReview = { member, week, existingId: existing?.id };
      element("exchange-review-text").textContent = `${member.name} · ${member.periods.length} 个忙碌时段 · ${week} 开始的一周。`;
      element("apply-member").textContent = existing ? `更新 ${existing.name} 的日程` : "加入计划";
      element("exchange-review").hidden = false;
    } catch (error) {
      if (request === exchangeRequest && exchangeDialog.open) showError("exchange-status", error.message);
    }
  });

  element("apply-member").addEventListener("click", () => {
    if (!memberReview || memberReview.week !== plan.week) return;
    const { member, existingId } = memberReview;
    const existing = plan.members.find((item) => item.id === existingId);
    if (existing) {
      const labels = new Map(existing.periods.map((period) => [`${period.day}/${period.start}/${period.end}`, period.label]));
      for (const period of member.periods) period.label = labels.get(`${period.day}/${period.start}/${period.end}`) || "";
      Object.assign(existing, member);
      selectedId = existing.id;
    } else {
      selectedId = `share-${member.shareKey}`;
      plan.members.push({ ...member, id: selectedId });
    }
    memberReview = null;
    exchangeDialog.close();
    updatePlan();
    element("exchange-summary").textContent = `已${existing ? "更新" : "加入"} ${member.name} 的日程`;
  });

  weekInput.addEventListener("change", () => {
    const week = weekInput.validity.valid ? mondayOf(weekInput.value) : plan.week;
    if (week !== plan.week) {
      plan.week = week;
      for (const member of plan.members) member.ready = false;
      importMessage = null;
      updatePlan();
    }
    renderWeekDate();
  });

  element("preferences").addEventListener("submit", (event) => event.preventDefault());
  element("preferences").addEventListener("input", () => {
    validRange = toMinutes(rangeStart.value) < toMinutes(rangeEnd.value);
    rangeStart.setAttribute("aria-invalid", String(!validRange));
    rangeEnd.setAttribute("aria-invalid", String(!validRange));
    showError("range-error", validRange ? "" : "请输入有效的起止时间，且结束时间晚于开始时间。");
    if (validRange) {
      plan.preferences = {
        start: rangeStart.value, end: rangeEnd.value,
        duration: Number(minimumLength.value), weekend: weekendInput.checked
      };
      savePlan();
    }
    renderResults();
  });

  element("add-member").addEventListener("click", () => openMemberEditor());
  element("rename-member").addEventListener("click", () => openMemberEditor(selectedMember()));
  memberList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-member]");
    if (!button) return;
    selectedId = button.dataset.member;
    renderMembers();
    focusSelectedMember();
  });

  element("member-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const name = element("member-name").value.trim();
    if (!name) {
      showError("name-error", "请输入昵称。");
      return;
    }
    if (memberBeingEdited) {
      memberBeingEdited.name = name;
    } else {
      selectedId = `member-${Date.now()}-${nextMemberNumber++}`;
      plan.members.push({ id: selectedId, name, ready: false, periods: [] });
    }
    memberDialog.close();
    updatePlan();
    focusSelectedMember();
  });

  element("remove-member").addEventListener("click", () => {
    const member = selectedMember();
    element("remove-description").textContent = `移除「${member.name}」及其 ${member.periods.length} 段日程？`;
    removeDialog.showModal();
  });

  element("remove-form").addEventListener("submit", (event) => {
    event.preventDefault();
    plan.members = plan.members.filter((member) => member.id !== selectedId);
    selectedId = plan.members[0]?.id;
    removeDialog.close();
    updatePlan();
    focusSelectedMember();
  });

  for (const [day, label] of weekdays.entries()) {
    element("slot-day").add(new Option(label, day));
  }
  element("add-slot").addEventListener("click", () => openPeriodEditor());
  slotList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-period]");
    if (button) openPeriodEditor(Number(button.dataset.period));
  });

  element("slot-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const period = {
      day: Number(element("slot-day").value),
      start: toMinutes(element("slot-start").value),
      end: toMinutes(element("slot-end").value),
      label: element("slot-label").value.trim()
    };
    if (!isPeriod(period)) {
      showError("slot-error", "结束时间须晚于开始时间。");
      return;
    }
    const member = selectedMember();
    if (periodBeingEdited === null) {
      member.periods.push(period);
    } else {
      member.periods[periodBeingEdited] = period;
    }
    slotDialog.close();
    updatePlan();
    element("add-slot").focus({ preventScroll: true });
  });

  element("delete-slot").addEventListener("click", () => {
    selectedMember().periods.splice(periodBeingEdited, 1);
    slotDialog.close();
    updatePlan();
    element("add-slot").focus({ preventScroll: true });
  });

  element("confirm-member").addEventListener("click", () => {
    selectedMember().ready = true;
    updatePlan();
    focusSelectedMember();
  });

  element("import-courses").addEventListener("click", () => {
    importTarget = { plan, week: plan.week, member: selectedMember() };
    fileInput.click();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    const target = importTarget;
    fileInput.value = "";
    if (!file || !target?.member) return;

    const targetIsCurrent = () => plan === target.plan && plan.week === target.week && plan.members.includes(target.member);
    let data;
    try {
      data = readCourseFile(await file.text());
    } catch {
      if (!targetIsCurrent()) return;
      importMessage = { id: target.member.id, kind: "error", text: "无法读取课表。请选择作业一中的 courses.json。" };
      renderMembers();
      return;
    }

    if (!targetIsCurrent()) return;
    const member = target.member;
    const timeKey = ({ day, start, end }) => `${day}-${start}-${end}`;
    const knownTimes = new Set(member.periods.map(timeKey));
    let added = 0;
    for (const period of data.periods) {
      const key = timeKey(period);
      if (knownTimes.has(key)) continue;
      knownTimes.add(key);
      member.periods.push(period);
      added++;
    }
    if (added > 0) member.ready = false;

    const summary = added ? `已导入 ${added} 段。` : "本次新增 0 段。";
    const skipped = data.skipped ? ` 略过 ${data.skipped} 条灰色课程。` : "";
    const review = added ? " 请核对计划周和晚课结束时间，再确认日程。" : "";
    importMessage = { id: member.id, text: summary + skipped + review };
    updatePlan();
  });

  element("copy-results").addEventListener("click", () => copyMatches(matches));
  resultList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-match]");
    if (button) copyMatches([matches[Number(button.dataset.match)]]);
  });
  for (const button of document.querySelectorAll("[data-close]")) {
    button.addEventListener("click", () => button.closest("dialog").close());
  }

  loadControls();
  renderMembers();
  renderResults();
})();
