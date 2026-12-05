import { AppError } from "../../utils/app-error.js";
import { withTransaction } from "../../utils/transaction.js";
import * as scheduleRepository from "./schedule.repository.js";
import * as offeringRepository from "../offering/offering.repository.js";
import * as studentRepository from "../student/student.repository.js";
import * as teacherRepository from "../teacher/teacher.repository.js";
import * as authHelpers from "../../utils/auth.helpers.js";
import * as academicRules from "../../utils/academic-rules.js";

// Validation Helper
const assertOfferingExists = async (offeringId, client) => {
  const offering = await offeringRepository.findPlainById(offeringId, client);
  if (!offering) {
    throw new AppError("Offering not found", 404);
  }
  return offering;
};

// Resolves the offering behind a schedule/exception row and asserts the actor owns it.
const assertOwnsOffering = async (offeringId, user, client) => {
  const offering = await assertOfferingExists(offeringId, client);

  if (user) {
    await authHelpers.assertAccessToOffering(user, offering, client);
  }

  return offering;
};

export const createSchedule = async (payload, user) => {
  return withTransaction(async (client) => {
    const offering = await assertOwnsOffering(payload.offering_id, user, client);

    // 0. Validate time format and ordering (start_time < end_time)
    const timeCheck = academicRules.validateTimeSlot(payload.start_time, payload.end_time);
    if (!timeCheck.isValid) {
      throw new AppError(timeCheck.error, 400);
    }

    // 1. Basic overlap check for this offering
    const existingSchedules = await scheduleRepository.findSchedulesByOffering(payload.offering_id, client);
    const hasOverlap = existingSchedules.some((sch) =>
      academicRules.detectScheduleConflict(sch, payload)
    );

    if (hasOverlap) {
      throw new AppError("Schedule overlaps with an existing schedule for this offering on this day", 409);
    }

    // 2. Teacher double-booking check across all offerings taught by this teacher
    if (offering.teacher_id) {
      const teacherConflicts = await scheduleRepository.findTeacherScheduleConflicts(
        offering.teacher_id,
        payload.day_of_week,
        payload.start_time,
        payload.end_time,
        null,
        client
      );
      if (teacherConflicts.length > 0) {
        const conflict = teacherConflicts[0];
        throw new AppError(
          `Schedule conflict: Teacher is already scheduled for ${conflict.course_code || "another class"} on ${payload.day_of_week} from ${conflict.start_time} to ${conflict.end_time}`,
          409
        );
      }
    }

    // 3. Room collision check
    if (payload.room) {
      const roomConflicts = await scheduleRepository.findRoomScheduleConflicts(
        payload.room,
        payload.day_of_week,
        payload.start_time,
        payload.end_time,
        null,
        client
      );
      if (roomConflicts.length > 0) {
        const conflict = roomConflicts[0];
        throw new AppError(
          `Room collision: Room ${payload.room} is already booked for ${conflict.course_code || "another class"} on ${payload.day_of_week} from ${conflict.start_time} to ${conflict.end_time}`,
          409
        );
      }
    }

    return scheduleRepository.createSchedule(payload, client);
  });
};

export const getSchedulesByOffering = async (offeringId, user) => {
  await assertOwnsOffering(offeringId, user);

  return scheduleRepository.findSchedulesByOffering(offeringId);
};

export const deleteSchedule = async (id, user) => {
  return withTransaction(async (client) => {
    const schedule = await scheduleRepository.findScheduleById(id, client);
    if (!schedule) {
      throw new AppError("Schedule not found", 404);
    }

    await assertOwnsOffering(schedule.offering_id, user, client);

    return scheduleRepository.deleteSchedule(id, client);
  });
};

export const createException = async (payload, user) => {
  return withTransaction(async (client) => {
    await assertOwnsOffering(payload.offering_id, user, client);

    if (payload.schedule_id) {
      const schedule = await scheduleRepository.findScheduleById(payload.schedule_id, client);
      if (!schedule || String(schedule.offering_id) !== String(payload.offering_id)) {
        throw new AppError("Invalid schedule ID for this offering", 400);
      }
    }

    // Validate new time slot if specified
    if (payload.new_start_time && payload.new_end_time) {
      const timeCheck = academicRules.validateTimeSlot(payload.new_start_time, payload.new_end_time);
      if (!timeCheck.isValid) {
        throw new AppError(timeCheck.error, 400);
      }
    }

    return scheduleRepository.createException(payload, client);
  });
};

export const getExceptionsByOffering = async (offeringId, user) => {
  await assertOwnsOffering(offeringId, user);

  return scheduleRepository.findExceptionsByOffering(offeringId);
};

export const deleteException = async (id, user) => {
  return withTransaction(async (client) => {
    const exception = await scheduleRepository.findExceptionById(id, client);
    if (!exception) {
      throw new AppError("Schedule exception not found", 404);
    }

    await assertOwnsOffering(exception.offering_id, user, client);

    return scheduleRepository.deleteException(id, client);
  });
};

// ── Teacher Schedules ────────────────────────────────────────────────────────────

/**
 * A teacher's weekly timetable, grouped by day. Scoped by the teacher's own
 * profile rather than an offering id, so there is nothing here to enumerate —
 * the caller only ever sees offerings they own.
 */
export const getTeacherSchedules = async (userId) => {
  const teacher = await teacherRepository.findByUserId(userId);
  if (!teacher) {
    throw new AppError("Teacher profile not found", 404);
  }

  const [schedules, exceptions] = await Promise.all([
    scheduleRepository.findSchedulesByTeacher(teacher.id),
    scheduleRepository.findExceptionsByTeacher(teacher.id),
  ]);

  const days = schedules.reduce((acc, schedule) => {
    if (!acc[schedule.day_of_week]) {
      acc[schedule.day_of_week] = [];
    }

    const matchingExceptions = exceptions.filter(
      (exception) => String(exception.schedule_id) === String(schedule.schedule_id)
    );

    acc[schedule.day_of_week].push({
      schedule_id: schedule.schedule_id,
      offering_id: schedule.offering_id,
      course_id: schedule.course_id,
      course_code: schedule.course_code,
      course_title: schedule.course_title,
      section: schedule.section,
      semester: schedule.semester,
      room: schedule.room,
      start_time: schedule.start_time,
      end_time: schedule.end_time,
      capacity: schedule.capacity,
      enrolled_count: schedule.enrolled_count,
      exceptions: matchingExceptions,
    });

    return acc;
  }, {});

  return { days, exceptions };
};

// ── Mobile Student Schedules ─────────────────────────────────────────────────────

export const getStudentSchedulesByStudentId = async (studentId) => {
  const student = await studentRepository.findById(studentId);
  if (!student) {
    throw new AppError("Student not found", 404);
  }

  const [schedules, exceptions] = await Promise.all([
    scheduleRepository.findSchedulesByStudent(studentId),
    scheduleRepository.findExceptionsByStudent(studentId),
  ]);
  const days = schedules.reduce((acc, schedule) => {
    if (!acc[schedule.day_of_week]) {
      acc[schedule.day_of_week] = [];
    }

    const matchingExceptions = exceptions.filter(
      (exception) => String(exception.schedule_id) === String(schedule.schedule_id)
    );

    acc[schedule.day_of_week].push({
      schedule_id: schedule.schedule_id,
      offering_id: schedule.offering_id,
      course_id: schedule.course_id,
      course_code: schedule.course_code,
      course_title: schedule.course_title,
      section: schedule.section,
      teacher_email: schedule.teacher_email,
      room: schedule.room,
      start_time: schedule.start_time,
      end_time: schedule.end_time,
      exceptions: matchingExceptions,
    });

    return acc;
  }, {});

  return { days, exceptions };
};

export const getStudentSchedules = async (userId) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  const [schedules, exceptions] = await Promise.all([
    scheduleRepository.findSchedulesByStudent(student.id),
    scheduleRepository.findExceptionsByStudent(student.id),
  ]);
  const days = schedules.reduce((acc, schedule) => {
    if (!acc[schedule.day_of_week]) {
      acc[schedule.day_of_week] = [];
    }

    const matchingExceptions = exceptions.filter(
      (exception) => String(exception.schedule_id) === String(schedule.schedule_id)
    );

    acc[schedule.day_of_week].push({
      schedule_id: schedule.schedule_id,
      offering_id: schedule.offering_id,
      course_id: schedule.course_id,
      course_code: schedule.course_code,
      course_title: schedule.course_title,
      section: schedule.section,
      teacher_email: schedule.teacher_email,
      room: schedule.room,
      start_time: schedule.start_time,
      end_time: schedule.end_time,
      exceptions: matchingExceptions,
    });

    return acc;
  }, {});

  const schedulesList = schedules.map((schedule) => {
    const matchingExceptions = exceptions.filter(
      (exception) => String(exception.schedule_id) === String(schedule.schedule_id)
    );

    return {
      id: schedule.schedule_id,
      schedule_id: schedule.schedule_id,
      offering_id: schedule.offering_id,
      course_id: schedule.course_id,
      course_code: schedule.course_code,
      course_title: schedule.course_title,
      credit_hours: schedule.credit_hours,
      section: schedule.section,
      teacher_name: schedule.teacher_name || "TBA",
      teacher_email: schedule.teacher_email,
      room: schedule.room || "TBA",
      day_of_week: schedule.day_of_week,
      start_time: schedule.start_time,
      end_time: schedule.end_time,
      status: "upcoming",
      offering: {
        id: schedule.offering_id,
        section: schedule.section,
        semester: schedule.semester,
        course: {
          id: schedule.course_id,
          code: schedule.course_code,
          title: schedule.course_title,
          credit_hours: schedule.credit_hours,
        },
        teacher: {
          name: schedule.teacher_name || "TBA",
          email: schedule.teacher_email,
        },
      },
      exceptions: matchingExceptions,
    };
  });

  Object.defineProperty(schedulesList, "days", {
    value: days,
    enumerable: false,
    writable: true,
  });
  Object.defineProperty(schedulesList, "exceptions", {
    value: exceptions,
    enumerable: false,
    writable: true,
  });

  return schedulesList;
};

export const getResolvedStudentTimetable = async (
  studentId,
  dateStr = new Date().toISOString().slice(0, 10),
) => {
  const date = new Date(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateStr) {
    throw new AppError("date must be a valid YYYY-MM-DD date", 400);
  }

  const [schedules, exceptions] = await Promise.all([
    scheduleRepository.findSchedulesByStudent(studentId),
    scheduleRepository.findExceptionsByStudent(studentId, undefined, dateStr),
  ]);

  return academicRules.resolveDailyTimetable({
    schedules,
    // The query selected this date; use its date-only value regardless of the pg process TZ.
    exceptions: exceptions.map((exception) => ({ ...exception, date: dateStr })),
    dateStr,
  });
};

export const getResolvedSchedulesForDate = async (userId, dateStr) => {
  const student = await studentRepository.findByUserId(userId);
  if (!student) {
    throw new AppError("Student profile not found", 404);
  }

  return getResolvedStudentTimetable(student.id, dateStr);
};
