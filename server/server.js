
import express from "express";
import cors from "cors";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import multer from "multer";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const app = express();

const __dirname = path.dirname(
  fileURLToPath(import.meta.url)
);

const PORT = 5000;
const SECRET = process.env.JWT_SECRET || "change-this-secret";

app.use(cors());
app.use(express.json());

const uploadFolder = path.join(__dirname, "uploads");

fs.mkdirSync(uploadFolder, { recursive: true });

app.use("/uploads", express.static(uploadFolder));

// DATABASE

const db = new Database(
  path.join(__dirname, "attendance.db")
);

db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  password TEXT,
  role TEXT,
  class_id INTEGER
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  section TEXT,
  academic_year TEXT
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER,
  roll_no TEXT,
  name TEXT,
  email TEXT,
  phone TEXT,
  guardian TEXT,
  photo TEXT,
  UNIQUE(class_id, roll_no)
);

CREATE TABLE IF NOT EXISTS timetable (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER,
  day TEXT,
  period INTEGER,
  subject TEXT,
  start_time TEXT,
  end_time TEXT,
  UNIQUE(class_id, day, period)
);

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER,
  date TEXT,
  reason TEXT,
  UNIQUE(class_id, date)
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER,
  student_id INTEGER,
  date TEXT,
  period INTEGER,
  status TEXT,
  marked_by INTEGER,
  UNIQUE(student_id, date, period)
);
`);

// DEFAULT ADMIN

const adminExists = db.prepare(
  "SELECT id FROM users WHERE username=?"
).get("admin");

if (!adminExists) {
  const password = bcrypt.hashSync("Admin@123", 10);

  db.prepare(`
    INSERT INTO users(username,password,role)
    VALUES(?,?,?)
  `).run("admin", password, "superadmin");
}

// AUTHENTICATION

function authenticate(req, res, next) {
  try {
    const token = (
      req.headers.authorization || ""
    ).replace("Bearer ", "");

    req.user = jwt.verify(token, SECRET);

    next();

  } catch {
    res.status(401).json({
      error: "Please login again."
    });
  }
}

function superAdmin(req, res, next) {
  if (req.user.role !== "superadmin") {
    return res.status(403).json({
      error: "Admin access required."
    });
  }

  next();
}

function canAccessClass(req, res, next) {
  const classId = Number(
    req.params.classId ||
    req.body.class_id ||
    req.query.classId
  );

  if (
    req.user.role === "superadmin" ||
    Number(req.user.class_id) === classId
  ) {
    return next();
  }

  res.status(403).json({
    error: "Access denied."
  });
}

// IMAGE UPLOAD

const storage = multer.diskStorage({
  destination: uploadFolder,

  filename: (req, file, cb) => {
    const filename =
      Date.now() + "-" +
      file.originalname.replace(/[^a-zA-Z0-9.-]/g, "_");

    cb(null, filename);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    cb(
      null,
      ["image/jpeg", "image/png", "image/webp"]
        .includes(file.mimetype)
    );
  }
});

// LOGIN

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;

  const user = db.prepare(
    "SELECT * FROM users WHERE username=?"
  ).get(username);

  if (
    !user ||
    !bcrypt.compareSync(password, user.password)
  ) {
    return res.status(401).json({
      error: "Invalid username or password."
    });
  }

  const token = jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role,
      class_id: user.class_id
    },
    SECRET,
    { expiresIn: "12h" }
  );

  res.json({
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      class_id: user.class_id
    }
  });
});

// GET CLASSES

app.get("/api/classes", authenticate, (req, res) => {
  let classes;

  if (req.user.role === "superadmin") {
    classes = db.prepare(`
      SELECT c.*,
      COUNT(s.id) AS student_count
      FROM classes c
      LEFT JOIN students s
      ON c.id = s.class_id
      GROUP BY c.id
    `).all();

  } else {
    classes = db.prepare(
      "SELECT * FROM classes WHERE id=?"
    ).all(req.user.class_id);
  }

  res.json(classes);
});

// CREATE CLASS

app.post(
  "/api/classes",
  authenticate,
  superAdmin,
  (req, res) => {

    const {
      name,
      section,
      academic_year
    } = req.body;

    try {
      const result = db.prepare(`
        INSERT INTO classes(name,section,academic_year)
        VALUES(?,?,?)
      `).run(name, section || "", academic_year || "");

      const classId = result.lastInsertRowid;

      const days = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday"
      ];

      const starts = [
        "09:00", "09:50", "10:40",
        "11:30", "13:00", "13:50"
      ];

      const ends = [
        "09:45", "10:35", "11:25",
        "12:15", "13:45", "14:35"
      ];

      const insert = db.prepare(`
        INSERT INTO timetable
        (class_id,day,period,subject,start_time,end_time)
        VALUES(?,?,?,?,?,?)
      `);

      const transaction = db.transaction(() => {
        days.forEach(day => {
          for (let i = 0; i < 6; i++) {
            insert.run(
              classId,
              day,
              i + 1,
              `Period ${i + 1}`,
              starts[i],
              ends[i]
            );
          }
        });
      });

      transaction();

      res.status(201).json({
        success: true,
        classId
      });

    } catch {
      res.status(409).json({
        error: "Class already exists."
      });
    }
  }
);

// CREATE CLASS ADMIN

app.post(
  "/api/class-admins",
  authenticate,
  superAdmin,
  (req, res) => {

    const {
      username,
      password,
      class_id
    } = req.body;

    try {
      const hash = bcrypt.hashSync(password, 10);

      db.prepare(`
        INSERT INTO users
        (username,password,role,class_id)
        VALUES(?,?,?,?)
      `).run(
        username,
        hash,
        "classadmin",
        class_id
      );

      res.json({
        success: true
      });

    } catch {
      res.status(409).json({
        error: "Username already exists."
      });
    }
  }
);

// GET STUDENTS

app.get(
  "/api/students",
  authenticate,
  (req, res) => {

    const classId =
      req.query.classId || req.user.class_id;

    if (
      req.user.role === "classadmin" &&
      Number(classId) !== Number(req.user.class_id)
    ) {
      return res.sendStatus(403);
    }

    const students = db.prepare(`
      SELECT * FROM students
      WHERE class_id=?
      ORDER BY roll_no
    `).all(classId);

    res.json(students);
  }
);

// ADD STUDENT

app.post(
  "/api/students",
  authenticate,
  upload.single("photo"),
  (req, res) => {

    const {
      class_id,
      roll_no,
      name,
      email,
      phone,
      guardian
    } = req.body;

    const classId =
      Number(class_id || req.user.class_id);

    if (
      req.user.role === "classadmin" &&
      classId !== Number(req.user.class_id)
    ) {
      return res.sendStatus(403);
    }

    try {
      const photo = req.file
        ? "/uploads/" + req.file.filename
        : "";

      db.prepare(`
        INSERT INTO students
        (class_id,roll_no,name,email,phone,guardian,photo)
        VALUES(?,?,?,?,?,?,?)
      `).run(
        classId,
        roll_no,
        name,
        email || "",
        phone || "",
        guardian || "",
        photo
      );

      res.json({
        success: true
      });

    } catch {
      res.status(409).json({
        error: "Roll number already exists."
      });
    }
  }
);

// UPDATE STUDENT

app.put(
  "/api/students/:id",
  authenticate,
  upload.single("photo"),
  (req, res) => {

    const student = db.prepare(
      "SELECT * FROM students WHERE id=?"
    ).get(req.params.id);

    if (!student) {
      return res.sendStatus(404);
    }

    if (
      req.user.role === "classadmin" &&
      student.class_id !== Number(req.user.class_id)
    ) {
      return res.sendStatus(403);
    }

    const {
      roll_no,
      name,
      email,
      phone,
      guardian
    } = req.body;

    const photo = req.file
      ? "/uploads/" + req.file.filename
      : student.photo;

    try {
      db.prepare(`
        UPDATE students
        SET roll_no=?,name=?,email=?,
        phone=?,guardian=?,photo=?
        WHERE id=?
      `).run(
        roll_no,
        name,
        email || "",
        phone || "",
        guardian || "",
        photo,
        student.id
      );

      res.json({
        success: true
      });

    } catch {
      res.status(409).json({
        error: "Roll number already exists."
      });
    }
  }
);

// DELETE STUDENT

app.delete(
  "/api/students/:id",
  authenticate,
  (req, res) => {

    const student = db.prepare(
      "SELECT * FROM students WHERE id=?"
    ).get(req.params.id);

    if (!student) {
      return res.sendStatus(404);
    }

    if (
      req.user.role === "classadmin" &&
      student.class_id !== Number(req.user.class_id)
    ) {
      return res.sendStatus(403);
    }

    db.prepare(
      "DELETE FROM attendance WHERE student_id=?"
    ).run(student.id);

    db.prepare(
      "DELETE FROM students WHERE id=?"
    ).run(student.id);

    res.json({
      success: true
    });
  }
);

// GET TIMETABLE

app.get(
  "/api/timetable/:classId",
  authenticate,
  canAccessClass,
  (req, res) => {

    const rows = db.prepare(`
      SELECT * FROM timetable
      WHERE class_id=?
      ORDER BY day,period
    `).all(req.params.classId);

    res.json(rows);
  }
);

// UPDATE TIMETABLE

app.put(
  "/api/timetable/:classId",
  authenticate,
  canAccessClass,
  (req, res) => {

    const update = db.prepare(`
      INSERT INTO timetable
      (class_id,day,period,subject,start_time,end_time)
      VALUES(?,?,?,?,?,?)

      ON CONFLICT(class_id,day,period)
      DO UPDATE SET
      subject=excluded.subject,
      start_time=excluded.start_time,
      end_time=excluded.end_time
    `);

    try {
      const transaction = db.transaction(() => {
        req.body.periods.forEach(p => {
          update.run(
            req.params.classId,
            p.day,
            p.period,
            p.subject,
            p.start_time,
            p.end_time
          );
        });
      });

      transaction();

      res.json({
        success: true
      });

    } catch {
      res.status(400).json({
        error: "Invalid timetable data."
      });
    }
  }
);

// ADD HOLIDAY

app.post(
  "/api/holidays/:classId",
  authenticate,
  canAccessClass,
  (req, res) => {

    db.prepare(`
      INSERT INTO holidays(class_id,date,reason)
      VALUES(?,?,?)

      ON CONFLICT(class_id,date)
      DO UPDATE SET reason=excluded.reason
    `).run(
      req.params.classId,
      req.body.date,
      req.body.reason || "Holiday"
    );

    res.json({
      success: true
    });
  }
);

// GET HOLIDAYS

app.get(
  "/api/holidays/:classId",
  authenticate,
  canAccessClass,
  (req, res) => {

    const holidays = db.prepare(`
      SELECT * FROM holidays
      WHERE class_id=?
      ORDER BY date DESC
    `).all(req.params.classId);

    res.json(holidays);
  }
);

// DELETE HOLIDAY

app.delete(
  "/api/holidays/:id",
  authenticate,
  (req, res) => {

    const holiday = db.prepare(
      "SELECT * FROM holidays WHERE id=?"
    ).get(req.params.id);

    if (
      !holiday ||
      (
        req.user.role === "classadmin" &&
        holiday.class_id !== Number(req.user.class_id)
      )
    ) {
      return res.sendStatus(403);
    }

    db.prepare(
      "DELETE FROM holidays WHERE id=?"
    ).run(req.params.id);

    res.json({
      success: true
    });
  }
);

// GET ATTENDANCE FOR A DATE AND PERIOD

app.get(
  "/api/attendance",
  authenticate,
  (req, res) => {

    const {
      classId,
      date,
      period
    } = req.query;

    if (
      req.user.role === "classadmin" &&
      Number(classId) !== Number(req.user.class_id)
    ) {
      return res.sendStatus(403);
    }

    const rows = db.prepare(`
      SELECT a.*,s.name,s.roll_no
      FROM attendance a
      JOIN students s
      ON a.student_id=s.id
      WHERE a.class_id=?
      AND a.date=?
      AND a.period=?
    `).all(classId, date, period);

    res.json(rows);
  }
);

// SAVE OR UPDATE ATTENDANCE

app.post(
  "/api/attendance",
  authenticate,
  (req, res) => {

    const {
      class_id,
      date,
      period,
      records
    } = req.body;

    if (
      req.user.role === "classadmin" &&
      Number(class_id) !== Number(req.user.class_id)
    ) {
      return res.sendStatus(403);
    }

    const holiday = db.prepare(`
      SELECT id FROM holidays
      WHERE class_id=? AND date=?
    `).get(class_id, date);

    if (holiday) {
      return res.status(409).json({
        error: "Attendance cannot be marked on a holiday."
      });
    }

    const save = db.prepare(`
      INSERT INTO attendance
      (class_id,student_id,date,period,status,marked_by)
      VALUES(?,?,?,?,?,?)

      ON CONFLICT(student_id,date,period)
      DO UPDATE SET
      status=excluded.status,
      marked_by=excluded.marked_by
    `);

    try {
      const transaction = db.transaction(() => {
        records.forEach(r => {
          if (
            !["Present","Absent","Late","Excused","Leave"].includes(r.status)
          ) {
            throw new Error("Invalid attendance status.");
          }

          save.run(
            class_id,
            r.student_id,
            date,
            period,
            r.status,
            req.user.id
          );
        });
      });

      transaction();

      res.json({
        success: true
      });

    } catch (e) {
      res.status(400).json({
        error: e.message
      });
    }
  }
);

// STUDENT ATTENDANCE REPORT

app.get(
  "/api/reports/student/:id",
  authenticate,
  (req, res) => {

    const student = db.prepare(
      "SELECT * FROM students WHERE id=?"
    ).get(req.params.id);

    if (
      !student ||
      (
        req.user.role === "classadmin" &&
        student.class_id !== Number(req.user.class_id)
      )
    ) {
      return res.sendStatus(404);
    }

    const records = db.prepare(`
      SELECT date,period,status
      FROM attendance
      WHERE student_id=?
      ORDER BY date DESC,period
    `).all(student.id);

    const totals = db.prepare(`
      SELECT
      COUNT(CASE WHEN status!='Leave' THEN 1 END) AS total,
      SUM(CASE WHEN status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended,
      SUM(CASE WHEN status='Present' THEN 1 ELSE 0 END) AS present,
      SUM(CASE WHEN status='Absent' THEN 1 ELSE 0 END) AS absent,
      SUM(CASE WHEN status='Late' THEN 1 ELSE 0 END) AS late,
      SUM(CASE WHEN status='Excused' THEN 1 ELSE 0 END) AS excused,\n       SUM(CASE WHEN status='Leave' THEN 1 ELSE 0 END) AS leave,\n       SUM(CASE WHEN status='Leave' THEN 1 ELSE 0 END) AS leave
      FROM attendance
      WHERE student_id=?
    `).get(student.id);

    const percentage = totals.total
      ? Math.round(totals.attended / totals.total * 10000) / 100
      : 0;

    res.json({
      student,
      records,
      totals,
      percentage
    });
  }
);

// CLASS ATTENDANCE REPORT

app.get(
  "/api/reports/class/:classId",
  authenticate,
  canAccessClass,
  (req, res) => {

    const students = db.prepare(`
      SELECT * FROM students
      WHERE class_id=?
      ORDER BY roll_no
    `).all(req.params.classId);

    const report = students.map(student => {

      const totals = db.prepare(`
        SELECT
        COUNT(CASE WHEN status!='Leave' THEN 1 END) AS total,
        SUM(CASE WHEN status IN ('Present','Late') THEN 1 ELSE 0 END) AS attended,
        SUM(CASE WHEN status='Absent' THEN 1 ELSE 0 END) AS absent
        FROM attendance
        WHERE student_id=?
      `).get(student.id);

      return {
        ...student,
        ...totals,
        percentage: totals.total
          ? Math.round(totals.attended / totals.total * 10000) / 100
          : 0
      };
    });

    res.json({
      class_id: req.params.classId,
      students: report
    });
  }
);

export default app;

if (process.env.NODE_ENV !== "production") {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}