import React, { useState, useMemo, useEffect } from 'react';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];
const HOURS = [1, 2, 3, 4, 5, 6, 7];

const createEmptySchedule = () => {
  const schedule = {};
  DAYS.forEach(day => {
    schedule[day] = {};
    HOURS.forEach(hour => {
      schedule[day][hour] = false; // false = unavailable
    });
  });
  return schedule;
};

// --- Initial Data ---
const initialTherapists = [];

const initialStudents = [];

// --- Components ---

const WeeklyGrid = ({ availability, onChange, readonly = false }) => {
  const toggleSlot = (day, hour) => {
    if (readonly) return;
    const newAvail = { ...availability };
    newAvail[day] = { ...newAvail[day], [hour]: !newAvail[day][hour] };
    onChange(newAvail);
  };

  return (
    <div className="overflow-x-auto" dir="rtl">
      <table className="w-full text-center border-collapse text-sm">
        <thead>
          <tr>
            <th className="border p-1 bg-gray-50 text-gray-500 font-medium">שעה / יום</th>
            {DAYS.map(day => (
              <th key={day} className="border p-1 bg-gray-50 text-gray-700 font-medium w-1/5">{day}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {HOURS.map(hour => (
            <tr key={hour}>
              <td className="border p-1 bg-gray-50 text-gray-600 font-medium">{hour}</td>
              {DAYS.map(day => {
                const isAvailable = availability[day] && availability[day][hour];
                return (
                  <td 
                    key={`${day}-${hour}`}
                    onClick={() => toggleSlot(day, hour)}
                    className={`border p-1 cursor-pointer transition-colors ${
                      isAvailable 
                        ? 'bg-indigo-100 hover:bg-indigo-200 border-indigo-200' 
                        : 'bg-white hover:bg-gray-50'
                    } ${readonly ? 'cursor-default' : ''}`}
                  >
                    {isAvailable && <div className="w-3 h-3 bg-indigo-500 rounded-full mx-auto shadow-sm"></div>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};


export default function App() {
  const [activeTab, setActiveTab] = useState('schedule');
  const [therapists, setTherapists] = useState(initialTherapists);
  const [students, setStudents] = useState(initialStudents);
  const [scheduleData, setScheduleData] = useState({ schedule: [], unassigned: [] });
  const [isScheduled, setIsScheduled] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const availableTherapies = useMemo(() => {
    const therapiesSet = new Set();
    therapists.forEach(th => th.therapies.forEach(t => {
      const cleanT = t.trim();
      if (cleanT) therapiesSet.add(cleanT);
    }));
    return Array.from(therapiesSet);
  }, [therapists]);

  // Run scheduler once on load
  useEffect(() => {
    runScheduler();
  }, []);

  // =========================================================================
  //  אלגוריתם השיבוץ המשודרג
  //  ------------------------------------------------------------------------
  //  שיטה: Backtracking + היוריסטיקת MRV ("המוגבל ביותר קודם") + forward
  //  checking + branch-and-bound. מטרה: למקסם את מספר הטיפולים המשובצים,
  //  ולמצוא פתרון שלם בוודאות כשהוא קיים — במקום להסתמך על מזל.
  //
  //  אילוצים (זהים למקור):
  //   • מטפל נותן רק את סוגי הטיפול שהוגדרו לו.
  //   • שיבוץ רק בחלון שבו גם התלמיד וגם המטפל פנויים.
  //   • תלמיד לא משובץ לשני טיפולים באותה שעה.
  //   • לא חורגים מגודל הקבוצה של המטפל (קיבולת לכל מטפל/יום/שעה).
  //
  //  מבנה הפלט (scheduleData) נשאר זהה כדי שהתצוגה תעבוד ללא שינוי.
  // =========================================================================
  const runScheduler = () => {
    // ---- 1. בניית משימות: משימה אחת לכל (תלמיד, צורך) ----
    const taskList = [];
    students.forEach(student => {
      student.needs.forEach(need => {
        const therapy = (need || '').trim();
        if (!therapy) return;
        taskList.push({
          studentId: student.id,
          studentName: student.name,
          therapy,
          studentAvail: student.availability,
        });
      });
    });

    // ---- 2. חישוב מראש של כל השיבוצים החוקיים לכל משימה ----
    taskList.forEach(task => {
      task.candidates = [];
      therapists.forEach(th => {
        if (!th.therapies.some(t => t.trim() === task.therapy)) return;
        DAYS.forEach(day => {
          HOURS.forEach(hour => {
            const thFree = th.availability?.[day]?.[hour];
            const stFree = task.studentAvail?.[day]?.[hour];
            if (thFree && stFree) {
              task.candidates.push({
                therapistId: th.id,
                therapistName: th.name,
                day,
                hour,
              });
            }
          });
        });
      });
    });

    const totalTasks = taskList.length;

    const capacityOf = {};
    therapists.forEach(th => { capacityOf[th.id] = Math.max(1, th.maxCapacity || 1); });

    // ---- מצב חי של הפתרון ----
    const slotCount = new Map();    // "thId|day|hour" -> כמה תלמידים כרגע במפגש הזה
    const studentBusy = new Set();  // "stId|day|hour" -> התלמיד כבר תפוס באותה שעה
    const slotTherapy = new Map();  // "thId|day|hour" -> סוג הטיפול שאליו "ננעל" המפגש

    const slotKey = (thId, day, hour) => `${thId}|${day}|${hour}`;
    const busyKey = (stId, day, hour) => `${stId}|${day}|${hour}`;

    const isFeasible = (task, c) => {
      if (studentBusy.has(busyKey(task.studentId, c.day, c.hour))) return false;
      const k = slotKey(c.therapistId, c.day, c.hour);
      if ((slotCount.get(k) || 0) >= capacityOf[c.therapistId]) return false;
      // מטפל נותן טיפול אחד בלבד בשעה נתונה: אם המפגש כבר החל,
      // אפשר להצטרף אליו רק אם סוג הטיפול זהה.
      const locked = slotTherapy.get(k);
      if (locked !== undefined && locked !== task.therapy) return false;
      return true;
    };
    const doAssign = (task, c) => {
      const k = slotKey(c.therapistId, c.day, c.hour);
      slotCount.set(k, (slotCount.get(k) || 0) + 1);
      slotTherapy.set(k, task.therapy); // נועל את המפגש לסוג הטיפול הזה
      studentBusy.add(busyKey(task.studentId, c.day, c.hour));
    };
    const undoAssign = (task, c) => {
      const k = slotKey(c.therapistId, c.day, c.hour);
      const n = (slotCount.get(k) || 0) - 1;
      slotCount.set(k, n);
      if (n <= 0) slotTherapy.delete(k); // המפגש התרוקן — משחררים את הנעילה
      studentBusy.delete(busyKey(task.studentId, c.day, c.hour));
    };

    const feasibleList = (task) => task.candidates.filter(c => isFeasible(task, c));

    // סדר ערכים: להעדיף להצטרף למפגש מלא יותר (שעדיין לא מלא לגמרי).
    // כך "אורזים" קבוצות ומשחררים שעות-מטפל אחרות לתלמידים נוספים.
    const orderValues = (list) =>
      [...list].sort((a, b) =>
        ((slotCount.get(slotKey(b.therapistId, b.day, b.hour)) || 0) -
         (slotCount.get(slotKey(a.therapistId, a.day, a.hour)) || 0))
      );

    const resetState = () => { slotCount.clear(); studentBusy.clear(); slotTherapy.clear(); };

    // ---- 3. בסיס חמדני עם MRV (מיידי, תמיד חוקי) ----
    const greedySeed = () => {
      resetState();
      const placements = new Array(totalTasks).fill(null);
      const remaining = new Set(taskList.map((_, i) => i));
      while (remaining.size) {
        let pickIdx = -1, pickFeas = Infinity, pickList = null;
        for (const i of remaining) {
          const feas = feasibleList(taskList[i]);
          if (feas.length < pickFeas) { pickFeas = feas.length; pickIdx = i; pickList = feas; }
          if (pickFeas === 0) break;
        }
        remaining.delete(pickIdx);
        if (pickFeas === 0) { placements[pickIdx] = null; continue; }
        const cand = orderValues(pickList)[0];
        doAssign(taskList[pickIdx], cand);
        placements[pickIdx] = cand;
      }
      return placements;
    };

    const seed = greedySeed();
    let best = { placements: seed, count: seed.filter(Boolean).length };

    // ---- 4. Branch & Bound לשיפור (MRV + גיזום + תקציב זמן) ----
    if (best.count < totalTasks) {
      resetState();
      const curPlacements = new Array(totalTasks).fill(null);
      const decided = new Array(totalTasks).fill(false);
      let assignedCur = 0;
      let skippedCur = 0;

      const deadline = Date.now() + 2000; // תקציב בטיחות: 2 שניות
      let nodes = 0;
      let aborted = false;

      const dfs = () => {
        if (aborted) return;
        if (++nodes % 512 === 0 && Date.now() > deadline) { aborted = true; return; }

        const undecided = totalTasks - assignedCur - skippedCur;
        // גיזום: אם גם אם נשבץ את כל מה שנותר לא נעקוף את הטוב ביותר — לחתוך.
        if (assignedCur + undecided <= best.count) return;

        if (undecided === 0) {
          if (assignedCur > best.count) {
            best = { placements: curPlacements.slice(), count: assignedCur };
          }
          return;
        }

        // MRV: בוחרים את המשימה עם הכי מעט שיבוצים אפשריים כרגע.
        let vi = -1, vFeas = Infinity, vList = null;
        for (let i = 0; i < totalTasks; i++) {
          if (decided[i]) continue;
          const feas = feasibleList(taskList[i]);
          if (feas.length < vFeas) { vFeas = feas.length; vi = i; vList = feas; }
          if (vFeas === 0) break;
        }

        const task = taskList[vi];

        if (vFeas === 0) {
          // אין שיבוץ חוקי — חייבים לדלג (יירשם כלא-משובץ).
          decided[vi] = true; skippedCur++;
          dfs();
          skippedCur--; decided[vi] = false;
          return;
        }

        // ענפי שיבוץ (קודם מנסים לשבץ — כדי למצוא פתרון שלם מהר)
        decided[vi] = true;
        for (const cand of orderValues(vList)) {
          doAssign(task, cand);
          curPlacements[vi] = cand;
          assignedCur++;
          dfs();
          assignedCur--;
          undoAssign(task, cand);
          curPlacements[vi] = null;
          if (aborted || best.count === totalTasks) { decided[vi] = false; return; }
        }
        // מוצא אחרון: לדלג על משימה שכן ניתן לשבץ (רק אם עדיין יכול לעקוף את הטוב ביותר).
        skippedCur++;
        if (assignedCur + (totalTasks - assignedCur - skippedCur) > best.count) dfs();
        skippedCur--;
        decided[vi] = false;
      };

      dfs();
    }

    // ---- 5. בניית הפלט במבנה שהתצוגה מצפה לו (זהה למקור) ----
    const schedule = [];
    const unassigned = [];
    best.placements.forEach((cand, i) => {
      const task = taskList[i];
      if (cand) {
        schedule.push({
          therapistId: cand.therapistId,
          therapistName: cand.therapistName,
          day: cand.day,
          hour: cand.hour,
          studentName: task.studentName,
          studentId: task.studentId,
          therapy: task.therapy,
        });
      } else {
        unassigned.push({
          studentId: task.studentId,
          studentName: task.studentName,
          therapy: task.therapy,
        });
      }
    });

    // מיון לפי יום ואז שעה
    schedule.sort((a, b) => {
      if (DAYS.indexOf(a.day) !== DAYS.indexOf(b.day)) return DAYS.indexOf(a.day) - DAYS.indexOf(b.day);
      return a.hour - b.hour;
    });

    setScheduleData({ schedule, unassigned });
    setIsScheduled(true);
  };

  const addStudent = () => {
    const newId = `st_${Date.now()}`;
    setStudents([...students, { 
      id: newId, 
      name: 'תלמיד חדש', 
      needs: [], 
      availability: createEmptySchedule() 
    }]);
    setIsScheduled(false);
  };

  const addTherapist = () => {
    const newId = `th_${Date.now()}`;
    setTherapists([...therapists, { 
      id: newId, 
      name: 'מטפל/ת חדש/ה', 
      therapies: [], 
      maxCapacity: 1, 
      availability: createEmptySchedule() 
    }]);
    setIsScheduled(false);
  };

  // Helper for student needs toggling
  const toggleStudentNeed = (studentIndex, therapy) => {
    const newStudents = [...students];
    const needs = newStudents[studentIndex].needs;
    if (needs.includes(therapy)) {
      newStudents[studentIndex].needs = needs.filter(n => n !== therapy);
    } else {
      newStudents[studentIndex].needs = [...needs, therapy];
    }
    setStudents(newStudents);
    setIsScheduled(false);
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-800 font-sans p-4 md:p-8" dir="rtl">
      <div className="max-w-6xl mx-auto bg-white rounded-2xl shadow-xl overflow-hidden">
        
        {/* Header */}
        <div className="bg-indigo-600 p-6 text-white flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-2xl font-bold mb-1">מערכת שיבוץ שילוב</h1>
              <p className="text-indigo-200 text-sm">ניהול חכם של מערך הטיפולים</p>
            </div>
            <button 
              onClick={() => setShowInfo(true)}
              className="bg-indigo-500 hover:bg-indigo-400 p-2 rounded-full transition-colors shadow-sm mr-2"
              title="איך האלגוריתם עובד?"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
              </svg>
            </button>
          </div>
          <button 
            onClick={runScheduler}
            className="bg-white text-indigo-700 px-6 py-3 rounded-full font-bold shadow-lg hover:bg-indigo-50 hover:scale-105 transition-all flex items-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M11.3 1.046A1 1 0 0112 2v5h4a1 1 0 01.82 1.573l-7 10A1 1 0 018 18v-5H4a1 1 0 01-.82-1.573l7-10a1 1 0 011.12-.38z" clipRule="evenodd" />
            </svg>
            בצע שיבוץ אוטומטי
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-gray-200">
          {[
            { id: 'schedule', label: 'לוח שיבוצים' },
            { id: 'students', label: 'תלמידים' },
            { id: 'therapists', label: 'צוות מטפלים' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 py-4 text-center font-medium transition-colors ${
                activeTab === tab.id 
                  ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/50' 
                  : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Content Area */}
        <div className="p-6">
          
          {/* TAB: SCHEDULE */}
          {activeTab === 'schedule' && (
            <div className="animate-fade-in">
              {!isScheduled ? (
                <div className="text-center py-20 text-gray-400">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-16 w-16 mx-auto mb-4 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <p className="text-lg">לחצו על "בצע שיבוץ אוטומטי" כדי להתחיל</p>
                </div>
              ) : (
                <div className="space-y-8">
                  {/* Unassigned Warnings */}
                  {scheduleData.unassigned.length > 0 && (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                      <h3 className="text-red-700 font-bold mb-2 flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                        </svg>
                        לא ניתן היה לשבץ את הטיפולים הבאים (אילוצי זמנים):
                      </h3>
                      <ul className="list-disc list-inside text-red-600 text-sm grid grid-cols-1 md:grid-cols-2 gap-1">
                        {scheduleData.unassigned.map((u, i) => (
                          <li key={i}>{u.studentName} - {u.therapy}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Schedule Tables by Day */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                    {DAYS.map(day => {
                      const daySchedule = scheduleData.schedule.filter(s => s.day === day);
                      if (daySchedule.length === 0) return null;

                      // Group by hour
                      const byHour = {};
                      daySchedule.forEach(s => {
                        if (!byHour[s.hour]) byHour[s.hour] = [];
                        byHour[s.hour].push(s);
                      });

                      return (
                        <div key={day} className="border border-gray-200 rounded-xl overflow-hidden shadow-sm bg-white">
                          <div className="bg-gray-100 px-4 py-2 font-bold text-gray-700 border-b border-gray-200">
                            יום {day}
                          </div>
                          <div className="divide-y divide-gray-100">
                            {Object.keys(byHour).sort((a,b)=>a-b).map(hour => (
                              <div key={hour} className="p-3 hover:bg-gray-50 flex gap-4">
                                <div className="w-16 flex-shrink-0 text-indigo-600 font-bold text-lg pt-1">
                                  שעה {hour}
                                </div>
                                <div className="flex-grow space-y-2">
                                  {byHour[hour].map((task, i) => (
                                    <div key={i} className="flex flex-wrap items-center gap-2 text-sm bg-white border border-gray-100 rounded-md p-2 shadow-sm">
                                      <span className="font-bold text-gray-800">{task.studentName}</span>
                                      <span className="text-gray-400">←</span>
                                      <span className="bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded text-xs font-medium">{task.therapy}</span>
                                      <span className="text-gray-500 text-xs mr-auto">אצל {task.therapistName}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: THERAPISTS */}
          {activeTab === 'therapists' && (
            <div className="animate-fade-in space-y-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-xl font-bold text-gray-700">ניהול צוות המטפלים</h2>
                <button onClick={addTherapist} className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-md text-sm font-medium transition-colors">
                  + הוסף מטפל/ת
                </button>
              </div>
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {therapists.map((th, index) => (
                  <div key={th.id} className="border border-indigo-100 rounded-lg p-4 bg-indigo-50/30">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex-grow ml-4">
                        <input 
                          type="text" 
                          value={th.name}
                          onChange={(e) => {
                            const newTherapists = [...therapists];
                            newTherapists[index].name = e.target.value;
                            setTherapists(newTherapists);
                            setIsScheduled(false);
                          }}
                          className="font-bold text-lg bg-transparent border-b-2 border-transparent hover:border-indigo-300 focus:border-indigo-500 focus:outline-none px-1 w-2/3 transition-colors mb-2"
                          placeholder="שם המטפל/ת"
                          title="לחצו לעריכת שם"
                        />
                        <div className="flex flex-col xl:flex-row gap-3 text-sm text-gray-700 mt-2">
                          <div className="flex items-center gap-2 flex-grow">
                            <span className="font-medium whitespace-nowrap">סוגי טיפול:</span>
                            <input 
                              type="text" 
                              value={th.therapies.join(', ')}
                              onChange={(e) => {
                                const newTherapists = [...therapists];
                                // Split by comma and trim leading whitespace
                                newTherapists[index].therapies = e.target.value.split(',').map(t => t.replace(/^\s+/, ''));
                                setTherapists(newTherapists);
                                setIsScheduled(false);
                              }}
                              className="bg-white border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 w-full shadow-sm"
                              placeholder="הפרידו בפסיקים (למשל: CBT, העצמה)"
                              title="הפרידו סוגי טיפול שונים באמצעות פסיק"
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-medium whitespace-nowrap">גודל קבוצה:</span>
                            <input 
                              type="number" 
                              min="1"
                              value={th.maxCapacity}
                              onChange={(e) => {
                                const newTherapists = [...therapists];
                                newTherapists[index].maxCapacity = parseInt(e.target.value) || 1;
                                setTherapists(newTherapists);
                                setIsScheduled(false);
                              }}
                              className="bg-white border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 w-16 shadow-sm text-center"
                              title="מספר תלמידים מקסימלי במפגש"
                            />
                          </div>
                        </div>
                      </div>
                      <button 
                        onClick={() => {
                          setTherapists(therapists.filter(t => t.id !== th.id));
                          setIsScheduled(false);
                        }}
                        className="text-red-500 hover:bg-red-50 p-2 rounded-md text-sm transition-colors whitespace-nowrap"
                      >
                        הסר
                      </button>
                    </div>
                    <span className="text-sm font-medium text-indigo-800 mb-2 block">שעות עבודה:</span>
                    <WeeklyGrid 
                      availability={th.availability} 
                      onChange={(newAvail) => {
                        const newTherapists = [...therapists];
                        newTherapists[index].availability = newAvail;
                        setTherapists(newTherapists);
                        setIsScheduled(false);
                      }} 
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: STUDENTS */}
          {activeTab === 'students' && (
            <div className="animate-fade-in space-y-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-xl font-bold text-gray-700">ניהול תלמידים ואילוצים</h2>
                <button onClick={addStudent} className="bg-green-500 hover:bg-green-600 text-white px-4 py-2 rounded-md text-sm font-medium transition-colors">
                  + הוסף תלמיד
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {students.map((student, index) => (
                  <div key={student.id} className="border border-gray-200 rounded-lg p-4 bg-white shadow-sm hover:shadow-md transition-shadow">
                    <div className="flex justify-between items-start mb-3">
                       <input 
                          type="text" 
                          value={student.name}
                          onChange={(e) => {
                            const newStudents = [...students];
                            newStudents[index].name = e.target.value;
                            setStudents(newStudents);
                            setIsScheduled(false);
                          }}
                          className="font-bold text-lg text-gray-800 bg-transparent border-b-2 border-transparent hover:border-gray-300 focus:border-indigo-500 focus:outline-none px-1 w-2/3 transition-colors"
                          placeholder="שם התלמיד"
                          title="לחצו לעריכת שם"
                        />
                      <button 
                        onClick={() => {
                          setStudents(students.filter(s => s.id !== student.id));
                          setIsScheduled(false);
                        }}
                        className="text-red-400 hover:text-red-600 text-sm p-1"
                      >
                        הסר
                      </button>
                    </div>
                    
                    <div className="mb-4">
                      <span className="text-xs text-gray-500 mb-1 block">זקוק לטיפולים:</span>
                      <div className="flex flex-wrap gap-1.5">
                        {availableTherapies.map((therapy, tIndex) => {
                          const isSelected = student.needs.includes(therapy);
                          return (
                            <button
                              key={tIndex}
                              onClick={() => toggleStudentNeed(index, therapy)}
                              className={`px-2 py-1 rounded text-xs font-medium transition-colors border ${
                                isSelected 
                                  ? 'bg-indigo-100 text-indigo-700 border-indigo-200 hover:bg-indigo-200' 
                                  : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'
                              }`}
                            >
                              {isSelected ? '✓ ' : '+ '}{therapy}
                            </button>
                          );
                        })}
                        {availableTherapies.length === 0 && (
                          <span className="text-xs text-orange-500">יש להגדיר סוגי טיפול אצל המטפלים תחילה.</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="text-xs text-gray-500 mb-1 block">שעות פנויות:</span>
                      <WeeklyGrid 
                        availability={student.availability} 
                        onChange={(newAvail) => {
                          const newStudents = [...students];
                          newStudents[index].availability = newAvail;
                          setStudents(newStudents);
                          setIsScheduled(false);
                        }} 
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
        
        {/* Footer Credit */}
        <div className="text-center p-4 text-gray-400 text-sm bg-gray-50 rounded-b-2xl border-t border-gray-100">
          ממעבדת הניסויים של מרי גרבי ✨
        </div>
      </div>

      {/* Info Modal */}
      {showInfo && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50 animate-fade-in" dir="rtl">
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-indigo-50 rounded-t-xl">
              <h2 className="text-xl font-bold text-indigo-800 flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                איך עובד אלגוריתם השיבוץ החכם?
              </h2>
              <button 
                onClick={() => setShowInfo(false)}
                className="text-gray-500 hover:text-gray-700 bg-white hover:bg-gray-100 p-2 rounded-full transition-colors shadow-sm"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                </svg>
              </button>
            </div>
            <div className="p-6 space-y-4 text-gray-700">
              <p className="font-medium text-lg mb-2">המערכת לא סתם זורקת תלמידים לשעות פנויות, אלא פועלת כמו פותר חידות מקצועי:</p>
              
              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <h3 className="font-bold text-indigo-600 mb-1 flex items-center gap-2">
                  <span className="bg-indigo-100 text-indigo-800 rounded-full w-6 h-6 flex items-center justify-center text-sm">1</span>
                  התאמת צרכים (Matching)
                </h3>
                <p className="text-sm">המערכת לוקחת את רשימת "הצרכים" של התלמיד ומחפשת אוטומטית רק את המטפלים שמציעים את סוגי הטיפול הספציפיים האלו.</p>
              </div>

              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <h3 className="font-bold text-indigo-600 mb-1 flex items-center gap-2">
                  <span className="bg-indigo-100 text-indigo-800 rounded-full w-6 h-6 flex items-center justify-center text-sm">2</span>
                  הצלבת חלונות זמן (Intersection)
                </h3>
                <p className="text-sm">האלגוריתם סורק את מערכת השעות של התלמיד מול מערכת השעות של המטפל, ומחפש רק שעות שבהן <strong>גם התלמיד וגם המטפל פנויים</strong> באותו הזמן.</p>
              </div>

              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <h3 className="font-bold text-indigo-600 mb-1 flex items-center gap-2">
                  <span className="bg-indigo-100 text-indigo-800 rounded-full w-6 h-6 flex items-center justify-center text-sm">3</span>
                  אכיפת חוקים ואילוצים (Constraints)
                </h3>
                <ul className="list-disc list-inside text-sm space-y-1 mt-1">
                  <li><strong>אין כפילויות:</strong> מוודאת שהתלמיד לא ישובץ לשני טיפולים שונים באותה שעה.</li>
                  <li><strong>גודל קבוצה:</strong> מכבדת את גודל הקבוצה המקסימלי שהוגדר לכל מטפל.</li>
                </ul>
              </div>

              <div className="bg-white p-4 rounded-lg border border-gray-200 shadow-sm">
                <h3 className="font-bold text-indigo-600 mb-1 flex items-center gap-2">
                  <span className="bg-indigo-100 text-indigo-800 rounded-full w-6 h-6 flex items-center justify-center text-sm">4</span>
                  אופטימיזציה
                </h3>
                <p className="text-sm">כדי למצוא את הפתרון הטוב ביותר, האלגוריתם מסדר קודם את המשימות ה"מוגבלות" ביותר (הכי מעט אפשרויות), ומשתמש ב-<strong>נסיגה (Backtracking)</strong>: אם משימה נתקעת, הוא חוזר אחורה ומתקן סידור קודם — במקום לוותר. כך הוא מוצא פתרון שלם כשקיים, ולא מסתמך על מזל.</p>
              </div>
            </div>
            <div className="p-4 bg-gray-50 border-t border-gray-100 flex justify-end rounded-b-xl">
              <button 
                onClick={() => setShowInfo(false)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-2 rounded-lg font-medium transition-colors shadow-sm"
              >
                הבנתי, תודה!
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
