
import { useEffect, useState } from "react";
import {
  LayoutDashboard, Users, ClipboardCheck, CalendarDays,
  Clock, FileText, LogOut, Menu, Plus, Search,
  Trash2, Edit, Download, GraduationCap
} from "lucide-react";
import { jsPDF } from "jspdf";
import { api, post, put } from "./api";
import "./App.css";

const today = new Date().toISOString().slice(0, 10);
const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const statuses = ["Present", "Absent", "Late", "Excused", "Leave"];

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("att_token"));
  const [user, setUser] = useState(
    JSON.parse(localStorage.getItem("att_user") || "null")
  );
  const [page, setPage] = useState("Dashboard");
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState("");
  const [students, setStudents] = useState([]);
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState("1");
  const [attendance, setAttendance] = useState({});
  const [timetable, setTimetable] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [reports, setReports] = useState([]);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [editingStudent, setEditingStudent] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);

  const isSuperAdmin = user?.role === "superadmin";

  async function loadClasses() {
    const data = await api("/classes");
    setClasses(data);
    if (data.length && !classId) setClassId(String(data[0].id));
  }

  async function loadStudents() {
    if (!classId) return;
    const data = await api(`/students?classId=${classId}`);
    setStudents(data);
  }

  async function loadAttendance() {
    if (!classId) return;
    const data = await api(
      `/attendance?classId=${classId}&date=${date}&period=${period}`
    );
    const map = {};
    (data.records || data || []).forEach(item => {
      map[item.student_id] = item.status;
    });
    setAttendance(map);
  }

  async function loadTimetable() {
    if (!classId) return;
    const data = await api(`/timetable/${classId}`);
    setTimetable(data);
  }

  async function loadHolidays() {
    if (!classId) return;
    const data = await api(`/holidays/${classId}`);
    setHolidays(data);
  }

  useEffect(() => {
    if (token) {
      loadClasses().catch(err => setError(err.message));
    }
  }, [token]);

  useEffect(() => {
    if (!token || !classId) return;
    loadStudents().catch(err => setError(err.message));
    loadTimetable().catch(err => setError(err.message));
    loadHolidays().catch(err => setError(err.message));
  }, [classId, token]);

  useEffect(() => {
    if (token && classId && page === "Attendance") {
      loadAttendance().catch(err => setError(err.message));
    }
  }, [classId, date, period, page, token]);

  async function login(e) {
    e.preventDefault();
    setError("");
    const form = new FormData(e.target);
    try {
      const result = await api("/login", post({
        username: form.get("username"),
        password: form.get("password")
      }));
      localStorage.setItem("att_token", result.token);
      localStorage.setItem("att_user", JSON.stringify(result.user));
      setToken(result.token);
      setUser(result.user);
    } catch (err) {
      setError(err.message);
    }
  }

  function logout() {
    localStorage.removeItem("att_token");
    localStorage.removeItem("att_user");
    setToken(null);
    setUser(null);
    setClasses([]);
    setStudents([]);
  }

  async function saveWholeDayLeave() {
    if (!confirm(`Mark every student as Leave for all six periods on ${date}?`)) return;
    try {
      for (const p of [1,2,3,4,5,6]) {
        await api("/attendance", post({
          class_id: Number(classId), date, period: p,
          records: students.map(student => ({ student_id: student.id, status: "Leave" }))
        }));
      }
      await loadAttendance();
      alert("Whole-day leave saved for all six periods.");
    } catch (err) { setError(err.message); }
  }

  async function saveAttendance() {
    try {
      await api("/attendance", post({
        class_id: Number(classId),
        date,
        period: Number(period),
        records: students.map(student => ({
          student_id: student.id,
          status: attendance[student.id] || "Present"
        }))
      }));
      alert("Attendance saved successfully.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function addStudent(e) {
    e.preventDefault();
    const formData = new FormData(e.target);
    formData.append("class_id", classId);
    try {
      await api("/students", {
        method: "POST",
        body: formData
      });
      e.target.reset();
      await loadStudents();
      alert("Student added successfully.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateStudent(e) {
    e.preventDefault();
    if (!editingStudent) return;
    const formData = new FormData(e.target);
    formData.set("roll_no", formData.get("roll_number") || "");
    formData.delete("roll_number");
    try {
      await api(`/students/${editingStudent.id}`, { method: "PUT", body: formData });
      setEditingStudent(null);
      await loadStudents();
      alert("Student profile updated successfully.");
    } catch (err) { setError(err.message); }
  }

  function photoUrl(photo) {
    if (!photo) return "";
    if (/^https?:\/\//i.test(photo)) return photo;
    const base = import.meta.env.VITE_API_BASE_URL ||
      (window.location.port === "5173" ? "http://localhost:5000" : window.location.origin);
    return `${base}${photo.startsWith("/") ? photo : `/uploads/${photo}`}`;
  }

  async function photoDataUrl(photo) {
    if (!photo) return null;
    try {
      const response = await fetch(photoUrl(photo));
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch { return null; }
  }

  async function circularPhotoDataUrl(dataUrl) {
    if (!dataUrl) return null;
    try {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = dataUrl; });
      const size = Math.min(image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
      ctx.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, size, size);
      return canvas.toDataURL("image/png");
    } catch { return dataUrl; }
  }

  async function loadOverallReports() {
    try {
      const response = await api(`/reports/class/${classId}`);
      setReports(response.students || response || []);
    } catch (err) { setError(err.message); }
  }

  async function deleteStudent(id) {
    if (!confirm("Delete this student?")) return;
    try {
      await api(`/students/${id}`, { method: "DELETE" });
      loadStudents();
    } catch (err) {
      setError(err.message);
    }
  }

  async function addClass(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    try {
      await api("/classes", post({ name: form.get("name") }));
      e.target.reset();
      await loadClasses();
      alert("Class created.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function addClassAdmin(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    try {
      await api("/class-admins", post({
        username: form.get("username"),
        password: form.get("password"),
        class_id: Number(form.get("class_id"))
      }));
      e.target.reset();
      alert("Class admin created.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveTimetable() {
    try {
      await api(`/timetable/${classId}`, put({ periods: timetable }));
      alert("Timetable saved.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function addHoliday(e) {
    e.preventDefault();
    const form = new FormData(e.target);
    try {
      await api(`/holidays/${classId}`, post({
        date: form.get("date"),
        reason: form.get("reason")
      }));
      e.target.reset();
      loadHolidays();
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteHoliday(id) {
    try {
      await api(`/holidays/${classId}/${id}`, { method: "DELETE" });
      loadHolidays();
    } catch (err) {
      setError(err.message);
    }
  }

  async function openStudentReport(student) {
    try {
      const data = await api(`/reports/student/${student.id}`);
      setSelectedStudent({ ...data, student });
      setPage("Student Report");
    } catch (err) {
      setError(err.message);
    }
  }

  async function downloadStudentPDF(student) {
    try {
      const report = await api(`/reports/student/${student.id}`);
      const totals = report.totals || report;
      const doc = new jsPDF();
      const width = doc.internal.pageSize.getWidth();
      doc.setFillColor(83, 55, 157); doc.rect(0, 0, width, 30, "F");
      doc.setTextColor(255,255,255); doc.setFont("helvetica","bold"); doc.setFontSize(17);
      doc.text("STUDENT ATTENDANCE REPORT", 14, 19);
      doc.setTextColor(45,42,58); doc.setFontSize(11);
      const img = await circularPhotoDataUrl(await photoDataUrl(student.photo || report.student?.photo));
      if (img) { try { doc.addImage(img, "PNG", 158, 38, 32, 32); doc.setDrawColor(220,216,230); doc.circle(174, 54, 16); } catch {} }
      doc.setFont("helvetica","bold"); doc.text("Student Details",14,42);
      doc.setFont("helvetica","normal");
      doc.text(`Name: ${student.name || report.student?.name || "-"}`,14,52);
      doc.text(`Roll Number: ${student.roll_number || student.roll_no || report.student?.roll_no || "-"}`,14,60);
      doc.text(`Email: ${student.email || report.student?.email || "-"}`,14,68);
      doc.text(`Phone: ${student.phone || report.student?.phone || "-"}`,14,76);
      doc.setDrawColor(220,216,230); doc.line(14,85,width-14,85);
      doc.setFont("helvetica","bold"); doc.text("Attendance Summary",14,96);
      const rows=[["Total Classes",totals.total||0],["Present",totals.present||0],["Absent",totals.absent||0],["Late",totals.late||0],["Excused",totals.excused||0],["Leave",totals.leave||0],["Attendance Percentage",`${report.percentage||0}%`]];
      let y=106;
      rows.forEach((r,i)=>{ if(i%2===0){doc.setFillColor(247,245,251);doc.rect(14,y-6,width-28,10,"F");} doc.setFont("helvetica",i===rows.length-1?"bold":"normal");doc.text(String(r[0]),18,y);doc.text(String(r[1]),width-18,y,{align:"right"});y+=12;});
      doc.setFontSize(9);doc.setTextColor(120,115,132);doc.text("Generated by AttendEase • Student Attendance Management System",14,285);
      doc.save(`${(student.name||"student").replace(/[^a-z0-9_-]/gi,"_")}-attendance-report.pdf`);
    } catch(err){setError(err.message);}
  }

  async function downloadClassPDF() {
    try {
      const response=await api(`/reports/class/${classId}`);
      const list=response.students||response||[];
      const doc=new jsPDF({orientation:"landscape"});
      const width=doc.internal.pageSize.getWidth(), height=doc.internal.pageSize.getHeight();
      let y=44;
      const header=()=>{
        doc.setFillColor(83,55,157);doc.rect(0,0,width,24,"F");doc.setTextColor(255,255,255);
        doc.setFont("helvetica","bold");doc.setFontSize(16);doc.text("CLASS ATTENDANCE REPORT",14,16);
        doc.setFontSize(9);doc.text(`Generated: ${new Date().toLocaleDateString()}`,width-14,16,{align:"right"});
        doc.setFillColor(239,235,248);doc.rect(10,27,width-20,11,"F");doc.setTextColor(50,47,62);doc.setFontSize(9);
        [["Photo",15],["Roll Number",35],["Student Name",75],["Total",145],["Present",175],["Absent",205],["Attendance %",240]].forEach(([t,x])=>doc.text(t,x,34));y=44;
      };
      header();
      for(let i=0;i<list.length;i++){
        const st=list[i];if(y>height-18){doc.addPage();header();}
        if(i%2===0){doc.setFillColor(250,249,252);doc.rect(10,y-7,width-20,15,"F");}
        const img=await circularPhotoDataUrl(await photoDataUrl(st.photo));if(img){try{doc.addImage(img,"PNG",15,y-6,10,10);}catch{}}
        doc.setFont("helvetica","normal");doc.setFontSize(9);doc.setTextColor(55,52,65);
        doc.text(String(st.roll_no??st.roll_number??"-"),35,y);doc.text(String(st.name||"-").slice(0,34),75,y);
        doc.text(String(st.total||0),145,y);doc.text(String(st.present||0),175,y);doc.text(String(st.absent||0),205,y);doc.text(`${st.percentage||0}%`,240,y);y+=15;
      }
      doc.setFontSize(8);doc.setTextColor(120,115,132);doc.text("AttendEase • Confidential student attendance record",14,height-8);
      doc.save("professional-class-attendance-report.pdf");
    }catch(err){setError(err.message);}
  }
  if (!token) {
    return (
      <div className="login-page">
        <form className="login-card" onSubmit={login}>
          <div className="login-logo"><GraduationCap size={34} /></div>
          <h1>Student Attendance</h1>
          <p>Sign in to manage attendance</p>
          {error && <div className="error">{error}</div>}
          <label>Username</label>
          <input name="username" required placeholder="Enter username" />
          <label>Password</label>
          <input name="password" type="password" required placeholder="Enter password" />
          <button className="primary-btn full-btn">Login</button>
          <small>Default admin: admin / Admin@123</small>
        </form>
      </div>
    );
  }

  const menu = [
    ["Dashboard", LayoutDashboard],
    ["Students", Users],
    ["Attendance", ClipboardCheck],
    ["Timetable", Clock],
    ["Holidays", CalendarDays],
    ["Reports", FileText]
  ];

  if (isSuperAdmin) menu.push(["Class Management", GraduationCap]);

  return (
    <div className="app-layout">
      <aside className={`sidebar ${mobileMenu ? "show" : ""}`}>
        <div className="brand">
          <GraduationCap size={28} />
          <span>AttendEase</span>
        </div>
        <div className="side-label">MAIN MENU</div>
        {menu.map(([name, Icon]) => (
          <button
            key={name}
            className={`nav-item ${page === name ? "active" : ""}`}
            onClick={() => { setPage(name); setMobileMenu(false); setError(""); }}
          >
            <Icon size={19} /> {name}
          </button>
        ))}
        <div className="sidebar-bottom">
          <div className="user-mini">
            <div className="avatar">{user?.username?.[0]?.toUpperCase() || "A"}</div>
            <div><b>{user?.username}</b><small>{user?.role}</small></div>
          </div>
          <button className="nav-item logout" onClick={logout}>
            <LogOut size={19} /> Logout
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => setMobileMenu(!mobileMenu)}>
            <Menu />
          </button>
          <div>
            <h2>{page}</h2>
            <p>Student Attendance Management System</p>
          </div>
          <div className="top-user">{user?.username}</div>
        </header>

        {error && <div className="error page-error">{error}</div>}

        <section className="page-body">
          {page === "Dashboard" && (
            <>
              <div className="welcome">
                <div><h1>Welcome, {user?.username}</h1><p>Here is your attendance overview.</p></div>
                <span>{new Date().toLocaleDateString()}</span>
              </div>
              <div className="stats-grid">
                <Stat title="Total Students" value={students.length} icon={<Users />} />
                <Stat title="Total Classes" value={classes.length} icon={<GraduationCap />} />
                <Stat title="Working Days" value="Mon - Sat" icon={<CalendarDays />} />
                <Stat title="Periods Per Day" value="6" icon={<Clock />} />
              </div>
              <div className="panel">
                <h3>Quick Actions</h3>
                <div className="quick-actions">
                  <button onClick={() => setPage("Attendance")}>Mark Attendance</button>
                  <button onClick={() => setPage("Students")}>Manage Students</button>
                  <button onClick={() => setPage("Reports")}>View Reports</button>
                </div>
              </div>
            </>
          )}

          {page === "Students" && (
            <>
              <div className="section-heading"><div><h3>Student Management</h3><p>Add and manage student profiles.</p></div></div>
              <div className="panel">
                <h3>Add New Student</h3>
                <form className="form-grid" onSubmit={addStudent}>
                  <Field label="Student Name" name="name" required />
                  <Field label="Roll Number" name="roll_number" required />
                  <Field label="Email" name="email" type="email" />
                  <Field label="Phone" name="phone" />
                  <div className="field"><label>Profile Photo</label><input name="photo" type="file" accept="image/*" /></div>
                  <button className="primary-btn"><Plus size={17} /> Add Student</button>
                </form>
              </div>
              <div className="panel">
                <div className="panel-title"><h3>Students List</h3><span>{students.length} students</span></div>
                <div className="table-wrap"><table>
                  <thead><tr><th>Photo</th><th>Name</th><th>Roll Number</th><th>Email</th><th>Actions</th></tr></thead>
                  <tbody>{students.map(s => (
                    <tr key={s.id}>
                      <td>{s.photo ? <img className="student-photo" src={photoUrl(s.photo)} alt={`${s.name} profile`} onError={e => { e.currentTarget.style.display = "none"; }} /> : <div className="avatar">{s.name?.[0]}</div>}</td>
                      <td>{s.name}</td><td>{s.roll_number || s.roll_no || "-"}</td><td>{s.email || "-"}</td>
                      <td className="actions">
                        <button title="Edit profile" onClick={() => setEditingStudent(s)}><Edit size={17} /></button>
                        <button title="View profile" onClick={() => openStudentReport(s)}><FileText size={17} /></button>
                        <button title="Download PDF" onClick={() => downloadStudentPDF(s)}><Download size={17} /></button>
                        <button title="Delete" onClick={() => deleteStudent(s.id)}><Trash2 size={17} /></button>
                      </td>
                    </tr>
                  ))}</tbody>
                </table></div>
              </div>
            </>
          )}

          {page === "Attendance" && (
            <div className="panel">
              <div className="section-heading"><div><h3>Daily Attendance</h3><p>Mark attendance separately for each period.</p></div></div>
              <div className="filters">
                {isSuperAdmin && <div className="field"><label>Class</label><select value={classId} onChange={e => setClassId(e.target.value)}>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
                <div className="field"><label>Date</label><input type="date" value={date} onChange={e => setDate(e.target.value)} /></div>
                <div className="field"><label>Subject / Period</label><select value={period} onChange={e => setPeriod(e.target.value)}>{[1,2,3,4,5,6].map(p => { const day=new Date(`${date}T12:00:00`).toLocaleDateString("en-US",{weekday:"long"}); const item=timetable.find(t=>t.day===day&&Number(t.period)===p); return <option key={p} value={p}>{item?.subject?.trim()||`Period ${p}`} (Period {p})</option>; })}</select></div>
                <button className="secondary-btn" onClick={loadAttendance}>Load Students</button>
                <button className="secondary-btn" onClick={() => setAttendance(Object.fromEntries(students.map(st => [st.id, "Leave"])))}>Mark Period Leave</button>
                <button className="secondary-btn" onClick={saveWholeDayLeave}>Mark Whole Day Leave</button>
              </div>
              <div className="table-wrap"><table>
                <thead><tr><th>Roll Number</th><th>Student Name</th><th>Attendance Status</th></tr></thead>
                <tbody>{students.map(s => (
                  <tr key={s.id}>
                    <td>{s.roll_number || s.roll_no || "-"}</td><td>{s.name}</td>
                    <td><select className="status-select" value={attendance[s.id] || "Present"} onChange={e => setAttendance({ ...attendance, [s.id]: e.target.value })}>
                      {statuses.map(st => <option key={st}>{st}</option>)}
                    </select></td>
                  </tr>
                ))}</tbody>
              </table></div>
              <button className="primary-btn save-btn" onClick={saveAttendance}>Save Attendance</button>
            </div>
          )}

          {page === "Timetable" && (
            <div className="panel">
              <div className="section-heading"><div><h3>Weekly Timetable</h3><p>Configure six periods from Monday to Saturday.</p></div></div>
              <div className="table-wrap"><table>
                <thead><tr><th>Day</th><th>Period</th><th>Subject</th><th>Start Time</th><th>End Time</th></tr></thead>
                <tbody>{weekdays.flatMap(day => [1,2,3,4,5,6].map(p => {
                  const index = timetable.findIndex(t => t.day === day && Number(t.period) === p);
                  const item = index >= 0 ? timetable[index] : { day, period: p, subject: "", start_time: "", end_time: "" };
                  return <tr key={`${day}-${p}`}>
                    <td>{day}</td><td>{p}</td>
                    {["subject","start_time","end_time"].map(key => <td key={key}><input type={key.includes("time") ? "time" : "text"} value={item[key] || ""} onChange={e => {
                      const next = [...timetable];
                      if (index >= 0) next[index] = { ...next[index], [key]: e.target.value };
                      else next.push({ ...item, [key]: e.target.value });
                      setTimetable(next);
                    }} /></td>)}
                  </tr>;
                }))}</tbody>
              </table></div>
              <button className="primary-btn save-btn" onClick={saveTimetable}>Save Timetable</button>
            </div>
          )}

          {page === "Holidays" && (
            <div className="panel">
              <h3>Manage Holidays</h3>
              <form className="form-grid" onSubmit={addHoliday}>
                <Field label="Holiday Date" name="date" type="date" required />
                <Field label="Reason" name="reason" required />
                <button className="primary-btn"><Plus size={17} /> Add Holiday</button>
              </form>
              <div className="table-wrap"><table>
                <thead><tr><th>Date</th><th>Reason</th><th>Action</th></tr></thead>
                <tbody>{holidays.map(h => <tr key={h.id}><td>{h.date}</td><td>{h.reason}</td><td><button onClick={() => deleteHoliday(h.id)}><Trash2 size={17} /></button></td></tr>)}</tbody>
              </table></div>
            </div>
          )}

          {page === "Reports" && (
            <div className="panel">
              <h3>Attendance Reports</h3>
              <p>View the complete class attendance summary here, or download a formatted PDF.</p>
              <div className="inline-form">
                <button className="secondary-btn" onClick={loadOverallReports}>View Overall Attendance</button>
                <button className="primary-btn" onClick={downloadClassPDF}><Download size={17} /> Download Class PDF</button>
              </div>
              {reports.length > 0 && <div className="table-wrap report-table"><table>
                <thead><tr><th>Roll Number</th><th>Student Name</th><th>Total Classes</th><th>Present</th><th>Absent</th><th>Late</th><th>Leave</th><th>Attendance %</th></tr></thead>
                <tbody>{reports.map((r, i) => <tr key={r.id || r.student_id || i}><td>{r.roll_no ?? r.roll_number ?? "-"}</td><td>{r.name || "-"}</td><td>{r.total || 0}</td><td>{r.present || 0}</td><td>{r.absent || 0}</td><td>{r.late || 0}</td><td>{r.leave || 0}</td><td>{r.percentage || 0}%</td></tr>)}</tbody>
              </table></div>}
              <div className="table-wrap report-table"><table>
                <thead><tr><th>Student</th><th>Roll Number</th><th>Profile Report</th></tr></thead>
                <tbody>{students.map(s => <tr key={s.id}><td>{s.name}</td><td>{s.roll_number}</td><td><button className="text-btn" onClick={() => openStudentReport(s)}>View Report</button> <button onClick={() => downloadStudentPDF(s)}><Download size={16} /></button></td></tr>)}</tbody>
              </table></div>
            </div>
          )}

          {page === "Student Report" && selectedStudent && (
            <div className="panel">
              <button className="text-btn" onClick={() => setPage("Students")}>← Back to Students</button>
              <h3>{selectedStudent.student.name}</h3>
              <p>Roll Number: {selectedStudent.student.roll_number}</p>
              <div className="stats-grid">
                <Stat title="Total Classes" value={selectedStudent.totals?.total || selectedStudent.total || 0} />
                <Stat title="Present" value={selectedStudent.totals?.present || selectedStudent.present || 0} />
                <Stat title="Absent" value={selectedStudent.totals?.absent || selectedStudent.absent || 0} />
                <Stat title="Attendance %" value={`${selectedStudent.percentage || 0}%`} />
              </div>
              <button className="primary-btn" onClick={() => downloadStudentPDF(selectedStudent.student)}><Download size={17} /> Download Student PDF</button>
            </div>
          )}

          {page === "Class Management" && isSuperAdmin && (
            <>
              <div className="panel">
                <h3>Create Class</h3>
                <form className="inline-form" onSubmit={addClass}>
                  <input name="name" placeholder="Enter class name (e.g. CSE-A)" required />
                  <button className="primary-btn"><Plus size={17} /> Create Class</button>
                </form>
                <div className="class-list">{classes.map(c => <span key={c.id}>{c.name}</span>)}</div>
              </div>
              <div className="panel">
                <h3>Create Class Admin</h3>
                <form className="form-grid" onSubmit={addClassAdmin}>
                  <Field label="Username" name="username" required />
                  <Field label="Password" name="password" type="password" required />
                  <div className="field"><label>Assign Class</label><select name="class_id" required>{classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
                  <button className="primary-btn">Create Admin</button>
                </form>
              </div>
            </>
          )}

          {editingStudent && (
            <div className="edit-overlay"><div className="panel edit-modal">
              <div className="panel-title"><h3>Edit Student Profile</h3><button type="button" className="text-btn" onClick={() => setEditingStudent(null)}>Close ✕</button></div>
              <form className="form-grid" onSubmit={updateStudent}>
                <Field label="Student Name" name="name" required defaultValue={editingStudent.name||""}/>
                <Field label="Roll Number" name="roll_number" required defaultValue={editingStudent.roll_number||editingStudent.roll_no||""}/>
                <Field label="Email" name="email" type="email" defaultValue={editingStudent.email||""}/>
                <Field label="Phone" name="phone" defaultValue={editingStudent.phone||""}/>
                <Field label="Guardian" name="guardian" defaultValue={editingStudent.guardian||""}/>
                <div className="field"><label>Replace Profile Photo (optional)</label><input name="photo" type="file" accept="image/jpeg,image/png,image/webp"/></div>
                {editingStudent.photo&&<div className="field"><label>Current Photo</label><img className="student-photo edit-photo" src={photoUrl(editingStudent.photo)} alt="Current profile"/></div>}
                <button className="primary-btn" type="submit">Save Profile Changes</button>
              </form>
            </div></div>
          )}
        </section>
      </main>
    </div>
  );
}

function Stat({ title, value, icon }) {
  return <div className="stat-card"><div><p>{title}</p><h2>{value}</h2></div><span>{icon}</span></div>;
}

function Field({ label, name, type = "text", required = false }) {
  return <div className="field"><label>{label}</label><input name={name} type={type} required={required} /></div>;
}
