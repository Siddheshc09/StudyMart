// controllers/paymentController.js

// Razorpay client instance (configured in ../config/razorpay)
const { instance } = require("../config/razorpay");

// Node's built-in crypto for HMAC and timing-safe compare
const crypto = require("crypto");

// Mongoose models
const Course = require("../models/Course");
const User = require("../models/User");

// Mail helper and templates
const mailSender = require("../utils/mailSender");
const {
  courseEnrollmentEmail,
} = require("../mail/templates/courseEnrollmentEmail");
const {
  paymentSuccessEmail,
} = require("../mail/templates/paymentSuccessEmail"); // <-- previously missing import

// Mongoose default (we use Types.ObjectId and sessions)
const { default: mongoose } = require("mongoose");

/**
 * Helper: isValidObjectId
 * - Safely checks if a value can be converted to a valid Mongo ObjectId.
 * - Using mongoose.isValidObjectId is fine, but this wrapper centralizes usage.
 */
const isValidObjectId = (id) => {
  return mongoose.isValidObjectId(id);
};

/**
 * capturePayment
 *
 * Creates a Razorpay order for the requested courses.
 * - Expects req.user.id (authenticated user) and req.body.courses = [{ courseId: "<id>" }, ...]
 * - Validates inputs and course existence and sums prices (in INR).
 * - Creates Razorpay order with amount in paise (integer).
 *
 * Improvements made:
 * - Input validation (type + presence).
 * - Returns appropriate HTTP status codes.
 * - Uses try/catch around DB operations.
 */
exports.capturePayment = async (req, res) => {
  const { courses } = req.body;
  const userId = req.user && req.user.id;

  // Validate request shape
  if (!userId) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  if (!Array.isArray(courses) || courses.length === 0) {
    return res
      .status(400)
      .json({ success: false, message: "Please provide courses array" });
  }

  let totalAmt = 0;

  // Validate each courseId and ensure course exists and user not already enrolled
  for (const courseItem of courses) {
    const courseId = courseItem && courseItem.courseId;
    if (!courseId || !isValidObjectId(courseId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid courseId provided" });
    }

    try {
      const course = await Course.findById(courseId).select("price studentsEnrolled"); // select specific information only 
      if (!course) {
        // Client requested a non-existent course
        return res.status(404).json({
          success: false,
          message: `Course not found for id: ${courseId}`,
        });
      }

      // Convert userId string to ObjectId for comparison if needed
      // Using mongoose.Types.ObjectId ensures consistent type-checking
      const uid = new mongoose.Types.ObjectId(userId);
      if (course.studentsEnrolled && course.studentsEnrolled.includes(uid)) {
        // Already enrolled -> prevent duplicate purchase for the same course
        return res.status(409).json({
          success: false,
          message: `User already enrolled in course ${courseId}`,
        });
      }

      // Accumulate amount (assumes course.price is in rupees and numeric)
      if (typeof course.price !== "number") {
        // Defensive check to avoid bad arithmetic
        return res.status(500).json({
          success: false,
          message: `Invalid price for course ${courseId}`,
        });
      }
      totalAmt += course.price;
    } catch (err) {
      console.error("DB error while validating course:", err);
      return res
        .status(500)
        .json({ success: false, message: "Internal server error" });
    }
  }

  // Build Razorpay options. Razorpay expects amount in paise (integer)
  const options = {
    amount: Math.round(totalAmt * 100), // convert to paise and round to integer
    currency: "INR",
    receipt: Date.now().toString(),
  };

  try {
    // Create Razorpay order
    const paymentResponse = await instance.orders.create(options);

    // Return the order details to the client (client will complete payment with Razorpay)
    return res.status(201).json({
      success: true,
      order: paymentResponse,
    });
  } catch (error) {
    console.error("Razorpay order creation failed:", error);
    return res
      .status(502)
      .json({ success: false, message: "Could not initiate payment order" });
  }
};

/**
 * verifyPayment
 *
 * Verifies the HMAC signature returned by Razorpay after payment.
 * If signature is valid, enrolls the student in the purchased courses.
 *
 * Security improvements:
 * - Uses constant-time comparison for signature using crypto.timingSafeEqual
 * - Validates inputs robustly
 *
 * Flow:
 * 1. Validate input presence
 * 2. Recompute expected signature and compare safely
 * 3. If valid -> call enrollStudents (which uses a transaction) and return its result to client
 */
exports.verifyPayment = async (req, res) => {
  const razorpay_order_id = req.body?.razorpay_order_id;
  const razorpay_payment_id = req.body?.razorpay_payment_id;
  const razorpay_signature = req.body?.razorpay_signature;
  const courses = req.body?.courses; // array
  const userId = req.user && req.user.id;

  // Basic validations
  if (
    !razorpay_order_id ||
    !razorpay_payment_id ||
    !razorpay_signature ||
    !Array.isArray(courses) ||
    courses.length === 0 ||
    !userId
  ) {
    return res.status(400).json({ success: false, message: "Invalid request" });
  }

  // Recreate the signed payload Razorpay uses: "<order_id>|<payment_id>"
  const payload = razorpay_order_id + "|" + razorpay_payment_id;

  // Compute HMAC with your secret key
  const expectedSignature = crypto
    .createHmac("sha256", process.env.RAZORPAY_SECRET)
    .update(payload.toString())
    .digest("hex");

  // Constant-time comparison to avoid timing attacks.
  // crypto.timingSafeEqual requires Buffers of the same length.
  try {
    const expectedBuf = Buffer.from(expectedSignature, "hex");
    const receivedBuf = Buffer.from(razorpay_signature, "hex");

    let signaturesMatch = false;
    if (expectedBuf.length === receivedBuf.length) {
      signaturesMatch = crypto.timingSafeEqual(expectedBuf, receivedBuf);
    } else {
      // Immediately false if lengths don't match
      signaturesMatch = false;
    }

    if (!signaturesMatch) {
      // Signature mismatch -> payment verification failed
      return res.status(400).json({ success: false, message: "Payment verification failed" });
    }
  } catch (err) {
    // Unexpected error (e.g., invalid hex) -> treat as verification failure
    console.error("Error while verifying signature:", err);
    return res.status(400).json({ success: false, message: "Payment verification failed" });
  }

  // If signature matches, proceed to enroll the student
  try {
    // enrollStudents returns structured result; handle success/failure appropriately
    const result = await enrollStudents(courses, userId);

    if (result.success) {
      return res.status(200).json({ success: true, message: "Payment verified and enrollment successful" });
    } else {
      // enrollStudents may return failure reason (e.g., DB error)
      // Use 500 when something went wrong on server side during enrollment
      return res.status(result.status || 500).json({ success: false, message: result.message || "Enrollment failed" });
    }
  } catch (err) {
    console.error("Unexpected error in enrollment:", err);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * enrollStudents
 *
 * Performs database updates to:
 *  - Add user to Course.studentsEnrolled (using $addToSet to avoid duplicates)
 *  - Add course to User.courses (using $addToSet)
 *
 * Executes all updates inside a MongoDB transaction to maintain atomicity.
 *
 * Returns:
 *  - { success: true } on success
 *  - { success: false, message: '...', status: 4xx/5xx } on failure
 *
 * Notes:
 *  - We intentionally do not abort enrollment on email failure (email is best-effort).
 *  - The function does minimal logging and returns errors to caller to decide HTTP response.
 */
const enrollStudents = async (courses, userId) => {
  // Validate inputs locally (defensive)
  if (!Array.isArray(courses) || courses.length === 0) {
    return { success: false, message: "No courses provided", status: 400 };
  }
  if (!userId || !isValidObjectId(userId)) {
    return { success: false, message: "Invalid userId", status: 400 };
  }

  // Start a session for a transaction
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    // We'll collect course names/emails to send mails AFTER the transaction commits.
    // Doing emails inside the transaction is not ideal (long-running ops inside tx).
    // Here we update DB inside tx, commit, then do emails separately.
    const enrolledCoursesInfo = []; // { courseId, courseName }

    // For each course, add the user to course.studentsEnrolled and add the course to user's courses
    for (const courseItem of courses) {
      const courseId = courseItem && courseItem.courseId;
      if (!courseId || !isValidObjectId(courseId)) {
        // Abort transaction and return error
        await session.abortTransaction();
        session.endSession();
        return { success: false, message: `Invalid courseId ${courseId}`, status: 400 };
      }

      // Use $addToSet to avoid duplicates (idempotent)
      const courseUpdate = await Course.findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(courseId) },
        { $addToSet: { studentsEnrolled: new mongoose.Types.ObjectId(userId) } },
        { new: true, session }
      ).select("courseName studentsEnrolled");

      if (!courseUpdate) {
        // Course not found -> rollback
        await session.abortTransaction();
        session.endSession();
        return { success: false, message: `Course not found: ${courseId}`, status: 404 };
      }

      // Update user's courses set
      const userUpdate = await User.findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(userId) },
        { $addToSet: { courses: new mongoose.Types.ObjectId(courseId) } },
        { new: true, session }
      ).select("email firstName lastName");

      if (!userUpdate) {
        // If user not found, rollback transaction
        await session.abortTransaction();
        session.endSession();
        return { success: false, message: `User not found`, status: 404 };
      }

      // Store data to send email later (after commit)
      enrolledCoursesInfo.push({
        courseId: courseId,
        courseName: courseUpdate.courseName,
        studentFirstName: userUpdate.firstName,
        studentEmail: userUpdate.email,
      });
    }

    // All DB updates succeeded -> commit transaction
    await session.commitTransaction();
    session.endSession();

    // Send enrollment emails outside the transaction (best-effort)
    // If email sending fails for any, we log but do not revert the DB update.
    for (const info of enrolledCoursesInfo) {
      try {
        const emailResponse = await mailSender(
          info.studentEmail,
          "Congratulations from StudyMart",
          courseEnrollmentEmail(info.courseName, `${info.studentFirstName}`)
        );
        console.log(`Enrollment email sent for course ${info.courseId}:`, emailResponse && emailResponse.response);
      } catch (mailErr) {
        // Log email problems; do not break enrollment flow
        console.error(`Failed to send enrollment email for course ${info.courseId} to ${info.studentEmail}`, mailErr);
      }
    }

    return { success: true };
  } catch (err) {
    // If anything in DB operations failed, attempt rollback and return error
    console.error("Transaction error during enrollStudents:", err);
    try {
      await session.abortTransaction();
      session.endSession();
    } catch (abortErr) {
      console.error("Error aborting transaction:", abortErr);
    }
    return { success: false, message: "Enrollment failed", status: 500 };
  }
};

/**
 * sendPaymentSuccessEmail
 *
 * Separate endpoint to send a payment success email (if needed).
 * - Expects orderId, paymentId, amount (probably in paise) and authenticated user.
 *
 * Improvements:
 * - Validates inputs and imports the paymentSuccessEmail template.
 * - Returns appropriate status codes.
 */
exports.sendPaymentSuccessEmail = async (req, res) => {
  const { orderId, paymentId, amount } = req.body;
  const userId = req.user && req.user.id;

  if (!orderId || !paymentId || typeof amount !== "number" || !userId) {
    return res
      .status(400)
      .json({ success: false, message: "Please provide orderId, paymentId, amount and be authenticated" });
  }

  try {
    const enrolledStudent = await User.findById(userId).select("firstName lastName email");
    if (!enrolledStudent) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    // Convert paise to rupees when rendering template if necessary
    const rupees = amount / 100;

    // Send mail (best-effort). If mail fails, we return 500 since the endpoint's job is to send mail.
    await mailSender(
      enrolledStudent.email,
      `Payment Received`,
      paymentSuccessEmail(
        `${enrolledStudent.firstName} ${enrolledStudent.lastName}`,
        rupees,
        orderId,
        paymentId
      )
    );

    return res.status(200).json({ success: true, message: "Payment email sent" });
  } catch (error) {
    console.error("error in sending mail", error);
    return res
      .status(500)
      .json({ success: false, message: "Could not send email" });
  }
};
