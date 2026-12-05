import { pool } from "./config/db.js";
import bcrypt from "bcryptjs";

async function seed() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run seed_full_it_data.js in production environment");
  }

  const seedPassword = process.env.SEED_DEFAULT_PASSWORD;
  if (!seedPassword || seedPassword.length < 8) {
    throw new Error(
      "SEED_DEFAULT_PASSWORD environment variable must be set (min 8 chars) before running seed_full_it_data.js"
    );
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    console.log("=== Starting comprehensive test data population ===");

    const defaultPasswordHash = await bcrypt.hash(seedPassword, 10);

    // ── 1. Department ──────────────────────────────────────────────────────────
    let deptId = 8;
    const deptCheck = await client.query("SELECT id FROM departments WHERE code = 'IT'");
    if (deptCheck.rows.length === 0) {
      const newDept = await client.query(
        "INSERT INTO departments (name, code, description) VALUES ($1, $2, $3) RETURNING id",
        ["Information Technology", "IT", "Department of Information Technology"]
      );
      deptId = newDept.rows[0].id;
    } else {
      deptId = deptCheck.rows[0].id;
      await client.query("UPDATE departments SET name = 'Information Technology', description = 'Department of Information Technology' WHERE id = $1", [deptId]);
    }
    console.log(`Department IT ID: ${deptId}`);

    // ── 2. Users (Admin, Teacher, Student) ─────────────────────────────────────
    // Admin IT
    const adminUserRes = await client.query(`
      INSERT INTO users (email, password_hash, name, role, is_active, password_changed)
      VALUES ('admin.it@unimate.com', $1, 'Engr. Tariq Mehmood', 'admin', true, false)
      ON CONFLICT (email) DO UPDATE
      SET name = 'Engr. Tariq Mehmood', role = 'admin', is_active = true
      RETURNING id
    `, [defaultPasswordHash]);
    const adminUserId = adminUserRes.rows[0].id;

    await client.query(`
      INSERT INTO admins (user_id, admin_id, department_id)
      VALUES ($1, 'IT-ADMIN-01', $2)
      ON CONFLICT (user_id) DO UPDATE
      SET admin_id = 'IT-ADMIN-01', department_id = $2
    `, [adminUserId, deptId]);
    console.log(`Admin User: admin.it@unimate.com (${adminUserId})`);

    // Teacher IT
    const teacherUserRes = await client.query(`
      INSERT INTO users (email, password_hash, name, role, is_active, password_changed)
      VALUES ('teacher.it@unimate.com', $1, 'Dr. Sarah Ahmed', 'teacher', true, false)
      ON CONFLICT (email) DO UPDATE
      SET name = 'Dr. Sarah Ahmed', role = 'teacher', is_active = true
      RETURNING id
    `, [defaultPasswordHash]);
    const teacherUserId = teacherUserRes.rows[0].id;

    const teacherRes = await client.query(`
      INSERT INTO teachers (user_id, employee_id, department_id)
      VALUES ($1, 'IT-FAC-042', $2)
      ON CONFLICT (user_id) DO UPDATE
      SET employee_id = 'IT-FAC-042', department_id = $2
      RETURNING id
    `, [teacherUserId, deptId]);
    const teacherId = teacherRes.rows[0].id;
    console.log(`Teacher User: teacher.it@unimate.com (${teacherUserId}), Teacher ID: ${teacherId}`);

    // Student IT
    const studentUserRes = await client.query(`
      INSERT INTO users (email, password_hash, name, role, is_active, password_changed)
      VALUES ('student.it@unimate.com', $1, 'Hamza Ali', 'student', true, false)
      ON CONFLICT (email) DO UPDATE
      SET name = 'Hamza Ali', role = 'student', is_active = true
      RETURNING id
    `, [defaultPasswordHash]);
    const studentUserId = studentUserRes.rows[0].id;

    const studentRes = await client.query(`
      INSERT INTO students (
        user_id, roll_number, batch, department_id, program, session, section,
        gender, date_of_birth, current_semester, phone, address, father_name,
        guardian_phone, guardian_relation, emergency_phone, target_cgpa, study_intensity
      )
      VALUES (
        $1, 'BSIT-F23-012', 2023, $2, 'BS Information Technology', 'Fall 2023 - 2027', 'A',
        'Male', '2003-05-14', 3, '+92 300 1234567', 'House 42, Street 7, Sector F-8, Islamabad',
        'Muhammad Ali', '+92 301 7654321', 'Father', '+92 300 9988776', 3.65, 'high'
      )
      ON CONFLICT (user_id) DO UPDATE
      SET roll_number = 'BSIT-F23-012', batch = 2023, department_id = $2,
          program = 'BS Information Technology', session = 'Fall 2023 - 2027', section = 'A',
          gender = 'Male', date_of_birth = '2003-05-14', current_semester = 3,
          phone = '+92 300 1234567', address = 'House 42, Street 7, Sector F-8, Islamabad',
          father_name = 'Muhammad Ali', guardian_phone = '+92 301 7654321',
          guardian_relation = 'Father', emergency_phone = '+92 300 9988776',
          target_cgpa = 3.65, study_intensity = 'high'
      RETURNING id
    `, [studentUserId, deptId]);
    const studentId = studentRes.rows[0].id;
    console.log(`Student User: student.it@unimate.com (${studentUserId}), Student ID: ${studentId}`);

    // ── 3. Courses ─────────────────────────────────────────────────────────────
    const courseData = [
      { code: "IT-201", title: "Database Systems & Design", creditHours: 3, hasPractical: true },
      { code: "IT-301", title: "Web Application Development", creditHours: 3, hasPractical: true },
      { code: "IT-401", title: "Cloud Computing & DevOps", creditHours: 3, hasPractical: true },
      { code: "IT-501", title: "Computer Networks & Security", creditHours: 3, hasPractical: false },
      { code: "IT-101", title: "Introduction to Information Tech", creditHours: 3, hasPractical: false },
    ];

    const courseMap = {};
    for (const c of courseData) {
      const cRes = await client.query(`
        INSERT INTO courses (code, title, credit_hours, has_practical, department_id)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (code) DO UPDATE
        SET title = $2, credit_hours = $3, has_practical = $4, department_id = $5
        RETURNING id
      `, [c.code, c.title, c.creditHours, c.hasPractical, deptId]);
      courseMap[c.code] = cRes.rows[0].id;
    }
    console.log("IT Courses created/updated:", Object.keys(courseMap));

    // ── 4. Course Offerings ────────────────────────────────────────────────────
    const currentSemester = "Fall 2024";
    const pastSemester = "Fall 2023";

    const offeringSpecs = [
      { code: "IT-201", semester: currentSemester, section: "A", capacity: 45, mid: 30, sessional: 20, final: 50, practical: 0 },
      { code: "IT-301", semester: currentSemester, section: "A", capacity: 45, mid: 30, sessional: 20, final: 50, practical: 0 },
      { code: "IT-401", semester: currentSemester, section: "A", capacity: 40, mid: 30, sessional: 20, final: 50, practical: 0 },
      { code: "IT-101", semester: pastSemester, section: "A", capacity: 50, mid: 30, sessional: 20, final: 50, practical: 0 },
    ];

    const offeringMap = {};
    for (const spec of offeringSpecs) {
      const courseId = courseMap[spec.code];
      const offRes = await client.query(`
        INSERT INTO course_offerings (course_id, teacher_id, semester, section, capacity, mid_weight, sessional_weight, final_weight, practical_weight)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (course_id, semester, section) DO UPDATE
        SET teacher_id = $2, capacity = $5, mid_weight = $6, sessional_weight = $7, final_weight = $8, practical_weight = $9
        RETURNING id
      `, [courseId, teacherId, spec.semester, spec.section, spec.capacity, spec.mid, spec.sessional, spec.final, spec.practical]);
      offeringMap[spec.code] = offRes.rows[0].id;
    }
    console.log("Offerings mapped:", offeringMap);

    // ── 5. Enrollments ─────────────────────────────────────────────────────────
    const enrollmentMap = {};
    for (const [code, offId] of Object.entries(offeringMap)) {
      const enrRes = await client.query(`
        INSERT INTO enrollments (student_id, offering_id, status)
        VALUES ($1, $2, 'enrolled')
        ON CONFLICT (student_id, offering_id) DO UPDATE
        SET status = 'enrolled'
        RETURNING id
      `, [studentId, offId]);
      enrollmentMap[code] = enrRes.rows[0].id;
    }
    console.log("Student Enrollments mapped:", enrollmentMap);

    // ── 6. Weekly Schedules & Exceptions ───────────────────────────────────────
    // Clean old schedules for these offerings to keep it clean and deterministic
    for (const offId of Object.values(offeringMap)) {
      await client.query("DELETE FROM schedules WHERE offering_id = $1", [offId]);
    }

    const scheduleSpecs = [
      { code: "IT-201", day: "Monday", start: "09:00:00", end: "10:30:00", room: "IT Lab 1" },
      { code: "IT-201", day: "Wednesday", start: "09:00:00", end: "10:30:00", room: "IT Lab 1" },
      { code: "IT-301", day: "Tuesday", start: "11:00:00", end: "12:30:00", room: "LH-03" },
      { code: "IT-301", day: "Thursday", start: "11:00:00", end: "12:30:00", room: "IT Lab 2" },
      { code: "IT-401", day: "Friday", start: "10:00:00", end: "12:00:00", room: "Cloud Lab" },
    ];

    const scheduleIds = [];
    for (const s of scheduleSpecs) {
      const offId = offeringMap[s.code];
      const sRes = await client.query(`
        INSERT INTO schedules (offering_id, day_of_week, start_time, end_time, room)
        VALUES ($1, $2, $3::time, $4::time, $5)
        RETURNING id
      `, [offId, s.day, s.start, s.end, s.room]);
      scheduleIds.push(sRes.rows[0].id);
    }
    console.log(`Created ${scheduleIds.length} weekly schedules.`);

    // Schedule Exception (rescheduled class for IT-301 next week)
    await client.query(`
      INSERT INTO schedule_exceptions (offering_id, schedule_id, date, exception_type, new_start_time, new_end_time, new_room)
      VALUES ($1, $2, CURRENT_DATE + INTERVAL '5 days', 'rescheduled', '14:00:00'::time, '15:30:00'::time, 'Seminar Hall B')
    `, [offeringMap["IT-301"], scheduleIds[2]]);
    console.log("Schedule exception created.");

    // ── 7. Attendance Sessions & Records ───────────────────────────────────────
    // Valid status: 'present', 'absent', 'late', 'leave'
    const attendanceStatuses = ["present", "present", "present", "late", "present", "present", "present", "absent", "present", "present"];
    for (const code of ["IT-201", "IT-301"]) {
      const offId = offeringMap[code];
      const enrId = enrollmentMap[code];

      for (let i = 0; i < 10; i++) {
        const daysAgo = 30 - (i * 3);
        const sessRes = await client.query(`
          INSERT INTO attendance_sessions (offering_id, date)
          VALUES ($1, CURRENT_DATE - ($2 || ' days')::interval)
          ON CONFLICT (offering_id, date) DO UPDATE
          SET date = EXCLUDED.date
          RETURNING id
        `, [offId, daysAgo]);
        const sessId = sessRes.rows[0].id;

        await client.query(`
          INSERT INTO attendance_records (session_id, enrollment_id, status)
          VALUES ($1, $2, $3)
          ON CONFLICT (session_id, enrollment_id) DO UPDATE
          SET status = $3
        `, [sessId, enrId, attendanceStatuses[i]]);
      }
    }
    console.log("Attendance sessions & records (20 total sessions) populated.");

    // ── 8. Assignments & Student Submissions ───────────────────────────────────
    // Clean old assignments for these offerings so we don't duplicate on re-run
    for (const offId of Object.values(offeringMap)) {
      await client.query("DELETE FROM assignments WHERE offering_id = $1", [offId]);
    }

    // IT-301 Assignment 1 (Done)
    const asg1Res = await client.query(`
      INSERT INTO assignments (offering_id, title, description, due_date, total_points, assessment_type, difficulty, priority, is_done)
      VALUES ($1, 'Building a REST API with Express & PostgreSQL',
              'Design a modular RESTful API following MVC architecture with JWT authentication, error handling, and unit tests.',
              CURRENT_TIMESTAMP - INTERVAL '7 days', 100, 'assignment', 'Medium', 'Critical', true)
      RETURNING id
    `, [offeringMap["IT-301"]]);
    const asg1Id = asg1Res.rows[0].id;

    await client.query(`
      INSERT INTO student_assignments (student_id, assignment_id, progress, status, submitted_at, text_content)
      VALUES ($1, $2, 100, 'done', CURRENT_TIMESTAMP - INTERVAL '8 days',
              'https://github.com/student-it/unimate-api-milestone1.git - Completed all endpoints with full test coverage.')
      ON CONFLICT (student_id, assignment_id) DO UPDATE
      SET progress = 100, status = 'done'
    `, [studentId, asg1Id]);

    // IT-301 Assignment 2 (Pending / Upcoming)
    const asg2Res = await client.query(`
      INSERT INTO assignments (offering_id, title, description, due_date, total_points, assessment_type, difficulty, priority, is_done)
      VALUES ($1, 'Next.js & Tailwind Responsive Dashboard',
              'Implement the frontend dashboard with server-side rendering, role-based protection, and mobile responsive layout.',
              CURRENT_TIMESTAMP + INTERVAL '6 days', 100, 'assignment', 'High', 'Moderate', false)
      RETURNING id
    `, [offeringMap["IT-301"]]);
    const asg2Id = asg2Res.rows[0].id;

    await client.query(`
      INSERT INTO student_assignments (student_id, assignment_id, progress, status, text_content)
      VALUES ($1, $2, 45, 'pending', 'Drafting component architecture and styling tokens.')
      ON CONFLICT (student_id, assignment_id) DO UPDATE
      SET progress = 45, status = 'pending'
    `, [studentId, asg2Id]);

    // IT-201 Assignment 1 (Database ERD & SQL)
    const asg3Res = await client.query(`
      INSERT INTO assignments (offering_id, title, description, due_date, total_points, assessment_type, difficulty, priority, is_done)
      VALUES ($1, 'Relational Database Schema Design & Normalization',
              'Construct an ERD for an enterprise university portal and normalize tables up to 3NF/BCNF.',
              CURRENT_TIMESTAMP - INTERVAL '14 days', 100, 'assignment', 'Medium', 'Normal', true)
      RETURNING id
    `, [offeringMap["IT-201"]]);
    const asg3Id = asg3Res.rows[0].id;

    await client.query(`
      INSERT INTO student_assignments (student_id, assignment_id, progress, status, submitted_at, text_content)
      VALUES ($1, $2, 100, 'done', CURRENT_TIMESTAMP - INTERVAL '15 days',
              'Submitted complete ERD diagram, SQL DDL script with constraints, and normalization proofs.')
      ON CONFLICT (student_id, assignment_id) DO UPDATE
      SET progress = 100, status = 'done'
    `, [studentId, asg3Id]);

    // IT-401 Assignment 1 (Docker & Cloud - Project)
    const asg4Res = await client.query(`
      INSERT INTO assignments (offering_id, title, description, due_date, total_points, assessment_type, difficulty, priority, is_done)
      VALUES ($1, 'Docker Containerization & CI/CD Pipeline',
              'Dockerize a full-stack web application with multi-stage builds and configure GitHub Actions for automated deployment.',
              CURRENT_TIMESTAMP + INTERVAL '10 days', 100, 'project', 'High', 'Normal', false)
      RETURNING id
    `, [offeringMap["IT-401"]]);
    const asg4Id = asg4Res.rows[0].id;

    await client.query(`
      INSERT INTO student_assignments (student_id, assignment_id, progress, status)
      VALUES ($1, $2, 10, 'pending')
      ON CONFLICT (student_id, assignment_id) DO UPDATE
      SET progress = 10, status = 'pending'
    `, [studentId, asg4Id]);
    console.log("Assignments and student submissions populated.");

    // ── 9. Grades ──────────────────────────────────────────────────────────────
    // Valid assessment_type: 'assignment', 'sessional', 'midterm', 'final', 'practical', 'quiz', 'presentation', 'project'
    // Clean old grades for these enrollments to ensure fresh consistent data
    for (const enrId of Object.values(enrollmentMap)) {
      await client.query("DELETE FROM grades WHERE enrollment_id = $1", [enrId]);
    }

    // IT-301 Grades
    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'midterm', 'Mid-Term Exam', 27.5, 30.0, NULL)
    `, [enrollmentMap["IT-301"]]);

    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'sessional', 'Quizzes & Class Participation', 18.5, 20.0, NULL)
    `, [enrollmentMap["IT-301"]]);

    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'assignment', 'REST API Assignment', 95.0, 100.0, $2)
    `, [enrollmentMap["IT-301"], asg1Id]);

    // IT-201 Grades
    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'midterm', 'Mid-Term Exam', 26.0, 30.0, NULL)
    `, [enrollmentMap["IT-201"]]);

    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'sessional', 'Database Quizzes & Labs', 19.0, 20.0, NULL)
    `, [enrollmentMap["IT-201"]]);

    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'assignment', 'Database ERD Assignment', 92.0, 100.0, $2)
    `, [enrollmentMap["IT-201"], asg3Id]);

    // Past semester IT-101 Complete Grades
    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'midterm', 'Mid-Term Exam', 28.0, 30.0, NULL)
    `, [enrollmentMap["IT-101"]]);

    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'sessional', 'Quizzes & Homework', 19.0, 20.0, NULL)
    `, [enrollmentMap["IT-101"]]);

    await client.query(`
      INSERT INTO grades (enrollment_id, assessment_type, title, score, max_score, reference_id)
      VALUES ($1, 'final', 'Final Comprehensive Examination', 46.5, 50.0, NULL)
    `, [enrollmentMap["IT-101"]]);
    console.log("Grades (Midterm, Sessional, Final, Assignments) populated.");

    // ── 10. Announcements & Targets ────────────────────────────────────────────
    // Announcement from Admin IT
    const ann1Res = await client.query(`
      INSERT INTO announcements (author_id, title, content, type, department_id, semester)
      VALUES ($1, 'Mid-Term Examination Schedule & Regulations - Fall 2024',
              'The Department of Information Technology mid-term examinations commence from November 12th. All students must bring their student cards. Mobile phones and smart watches are strictly prohibited in examination halls.',
              'academic', $2, 'Fall 2024')
      RETURNING id
    `, [adminUserId, deptId]);
    const ann1Id = ann1Res.rows[0].id;

    // Announcement from Teacher IT
    const ann2Res = await client.query(`
      INSERT INTO announcements (author_id, title, content, type, department_id, semester, offering_id)
      VALUES ($1, 'Project Milestone 1 Feedback & Milestone 2 Guidelines (IT-301)',
              'Great work on REST API submissions! Detailed code review notes are uploaded on the portal. For Milestone 2, ensure responsive Tailwind styles and proper error boundaries.',
              'course', $2, 'Fall 2024', $3)
      RETURNING id
    `, [teacherUserId, deptId, offeringMap["IT-301"]]);
    const ann2Id = ann2Res.rows[0].id;

    // Link target offering
    await client.query(`
      INSERT INTO announcement_offerings (announcement_id, offering_id)
      VALUES ($1, $2)
      ON CONFLICT (announcement_id, offering_id) DO NOTHING
    `, [ann2Id, offeringMap["IT-301"]]);

    // Student read receipt for Announcement 1
    await client.query(`
      INSERT INTO announcement_reads (announcement_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (announcement_id, user_id) DO NOTHING
    `, [ann1Id, studentUserId]);
    console.log("Announcements and read receipts populated.");

    // ── 11. Events ─────────────────────────────────────────────────────────────
    await client.query(`
      INSERT INTO events (title, description, category, date, location)
      VALUES
      ('Annual IT Tech Expo & Hackathon 2024',
       'A 24-hour university-wide hackathon focusing on AI agents, Cloud Computing, and Mobile solutions with industry cash prizes.',
       'academic', CURRENT_TIMESTAMP + INTERVAL '12 days', 'Main Auditorium & IT Wing'),
      ('Industry Seminar: Enterprise DevOps & Cloud Native Architecture',
       'Keynote by Lead Solutions Architect from AWS on microservices, Kubernetes orchestration, and serverless best practices.',
       'workshop', CURRENT_TIMESTAMP + INTERVAL '5 days', 'Seminar Hall B'),
      ('Campus Recruitment & Tech Career Fair',
       'Over 30 top tech companies and software houses recruiting graduating seniors and offering summer internships.',
       'career', CURRENT_TIMESTAMP + INTERVAL '25 days', 'Central Sports Complex')
    `);
    console.log("Events populated.");

    // ── 12. Notifications ──────────────────────────────────────────────────────
    // Valid types: 'announcement', 'grade', 'enrollment', 'assignment', 'attendance', 'general'
    const notifications = [
      // For Student IT
      {
        userId: studentUserId,
        type: "grade",
        priority: "HIGH",
        scope: "individual",
        entityType: "grade",
        title: "Grade Posted: REST API Assignment",
        message: "Your score for Building a REST API in IT-301 has been posted: 95/100 (A+).",
        isRead: false
      },
      {
        userId: studentUserId,
        type: "assignment",
        priority: "MEDIUM",
        scope: "individual",
        entityType: "assignment",
        title: "Assignment Due in 6 Days",
        message: "Next.js & Tailwind Responsive Dashboard in Web Application Development is due on Sunday.",
        isRead: false
      },
      {
        userId: studentUserId,
        type: "announcement",
        priority: "LOW",
        scope: "course",
        entityType: "announcement",
        title: "New Announcement in IT-301",
        message: "Dr. Sarah Ahmed posted Milestone 2 guidelines and review notes.",
        isRead: true
      },
      {
        userId: studentUserId,
        type: "attendance",
        priority: "LOW",
        scope: "course",
        entityType: "attendance",
        title: "Attendance Recorded",
        message: "Marked present for IT-201 Database Systems lab session today.",
        isRead: true
      },
      // For Teacher IT
      {
        userId: teacherUserId,
        type: "assignment",
        priority: "MEDIUM",
        scope: "course",
        entityType: "assignment",
        title: "New Assignment Submission",
        message: "Hamza Ali (BSIT-F23-012) submitted Relational Database Schema Design.",
        isRead: false
      },
      {
        userId: teacherUserId,
        type: "attendance",
        priority: "LOW",
        scope: "course",
        entityType: "attendance",
        title: "Schedule Reminder: IT-201 Lab",
        message: "You have a scheduled database lab today at 09:00 AM in IT Lab 1.",
        isRead: true
      },
      // For Admin IT
      {
        userId: adminUserId,
        type: "general",
        priority: "LOW",
        scope: "department",
        entityType: "system",
        title: "Department Enrollment Complete",
        message: "Fall 2024 course offerings and timetable allocations have been synchronized.",
        isRead: false
      }
    ];

    for (const n of notifications) {
      await client.query(`
        INSERT INTO notifications (user_id, type, priority, scope, entity_type, title, message, is_read)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `, [n.userId, n.type, n.priority, n.scope, n.entityType, n.title, n.message, n.isRead]);
    }
    console.log(`Created ${notifications.length} notifications.`);

    // ── 13. Community Posts, Comments & Likes ──────────────────────────────────
    // Post 1 by Teacher IT
    const post1Res = await client.query(`
      INSERT INTO community_posts (author_id, title, content, type, status, department_id)
      VALUES ($1, 'Recommended Preparation & Resources for Cloud Computing (IT-401)',
              'Welcome students! For our upcoming labs on Docker & Kubernetes, please review the AWS Well-Architected Framework whitepapers and install Docker Desktop on your machines. Looking forward to an exciting semester!',
              'resource', 'active', $2)
      RETURNING id
    `, [teacherUserId, deptId]);
    const post1Id = post1Res.rows[0].id;

    // Post 2 by Student IT
    const post2Res = await client.query(`
      INSERT INTO community_posts (author_id, title, content, type, status, department_id)
      VALUES ($1, 'Study Group for Database Systems (IT-201) Normalization & SQL',
              'Hey everyone! We are organizing a weekly study group this Thursday at 3:30 PM in the central library (Discussion Room 2). We will practice BCNF decomposition and query optimization. Anyone from IT or CS is welcome to join!',
              'study_group', 'active', $2)
      RETURNING id
    `, [studentUserId, deptId]);
    const post2Id = post2Res.rows[0].id;

    // Post 3 by Admin IT
    const post3Res = await client.query(`
      INSERT INTO community_posts (author_id, title, content, type, status, department_id)
      VALUES ($1, 'IT Department Computing Labs Extended Hours for Mid-Terms',
              'To assist students with course projects and exam preparation, IT Lab 1 and IT Lab 2 will remain open until 8:00 PM on weekdays with lab engineer support.',
              'general', 'active', $2)
      RETURNING id
    `, [adminUserId, deptId]);
    const post3Id = post3Res.rows[0].id;

    // Comments
    // Student commenting on Teacher's post
    await client.query(`
      INSERT INTO post_comments (post_id, author_id, content, status)
      VALUES ($1, $2, 'Thank you Dr. Sarah! The AWS whitepapers were very insightful. Can we also use Linux containers for the lab?', 'active')
    `, [post1Id, studentUserId]);

    // Teacher replying to Student's comment
    await client.query(`
      INSERT INTO post_comments (post_id, author_id, content, status)
      VALUES ($1, $2, 'Yes absolutely, Ubuntu or Alpine Linux containers are recommended.', 'active')
    `, [post1Id, teacherUserId]);

    // Teacher commenting on Student's study group post
    await client.query(`
      INSERT INTO post_comments (post_id, author_id, content, status)
      VALUES ($1, $2, 'Great initiative Hamza! Feel free to stop by my office during consultation hours if your group gets stuck on multi-valued dependencies.', 'active')
    `, [post2Id, teacherUserId]);

    // Admin commenting on Student's study group post
    await client.query(`
      INSERT INTO post_comments (post_id, author_id, content, status)
      VALUES ($1, $2, 'Discussion Room 2 has been reserved for your group from 3:30 PM to 5:00 PM. Best of luck!', 'active')
    `, [post2Id, adminUserId]);

    // Likes
    // Teacher likes Student's post
    await client.query(`
      INSERT INTO post_likes (post_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (post_id, user_id) DO NOTHING
    `, [post2Id, teacherUserId]);

    // Admin likes Student's post
    await client.query(`
      INSERT INTO post_likes (post_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (post_id, user_id) DO NOTHING
    `, [post2Id, adminUserId]);

    // Student likes Teacher's post
    await client.query(`
      INSERT INTO post_likes (post_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (post_id, user_id) DO NOTHING
    `, [post1Id, studentUserId]);

    // Student and Teacher like Admin's post
    await client.query(`
      INSERT INTO post_likes (post_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (post_id, user_id) DO NOTHING
    `, [post3Id, studentUserId]);

    await client.query(`
      INSERT INTO post_likes (post_id, user_id)
      VALUES ($1, $2)
      ON CONFLICT (post_id, user_id) DO NOTHING
    `, [post3Id, teacherUserId]);

    console.log("Community posts, comments, and likes populated.");

    await client.query("COMMIT");
    console.log("=== COMPLETED: All tables populated successfully! ===");

  } catch (error) {
    await client.query("ROLLBACK");
    console.error("=== TRANSACTION ROLLED BACK DUE TO ERROR ===", error);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  console.error("Fatal seed error:", err);
  process.exit(1);
});
