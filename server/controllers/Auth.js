const User = require("../models/User");
const OTP = require("../models/OTP");
const otpGenerator = require("otp-generator");
const bcrypt = require("bcryptjs");
// const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
require("dotenv").config();
const mailSender = require("../utils/mailSender");
const otpTemplate = require("../mail/templates/emailVerificationTemplate"); 
const Profile = require("../models/Profile");
//SendOTP
exports.sendOTP = async (req, res) => {
  try {
    const { email } = req.body;

    // Check if user is already present
    // Find user with provided email
    const checkUserPresent = await User.findOne({ email });
    // to be used in case of signup

    // If user found with provided email
    if (checkUserPresent) {
      // Return 401 Unauthorized status code with error message
      return res.status(401).json({
        success: false,
        message: `User is Already Registered`,
      });
    }

    // Generate OTP
    var otp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      lowerCaseAlphabets: false,
      specialChars: false,
    });

    // Check unique otp or not
    const result = await OTP.findOne({ otp: otp });
    console.log("Result is Generate OTP Func");
    console.log("OTP", otp);
    console.log("Result", result);
    while (result) {
      otp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        lowerCaseAlphabets: false,
        specialChars: false,
      });
    }
    const otpPayload = { email, otp };// we didn't set createdAt here because by default it it 5*60 is otp model
    // create an entry for otp
    const otpBody = await OTP.create(otpPayload);
    //console.log("OTP Body", otpBody);

      // otpTemplate —
      // This is likely a function defined somewhere in your code. Its job is to generate an email message (HTML or text) that includes the OTP code.
      // function otpTemplate(otp) {
      //   return `
      //     <h2>Your OTP Code</h2>
      //     <p>Use the following code to verify your account:</p>
      //     <h1>${otp}</h1>
      //   `;
      // }

      const emailBody = otpTemplate(otp);
      // Send email using mailSender
      await mailSender(email, "Your OTP Code", emailBody);
      console.log("Email sent successfully.");

    res.status(200).json({
      success: true,
      message: `OTP Sent Successfully`,otp,
    });
  }
  catch (error) {
    console.log(error.message);
    return res.status(500).json({ success: false, error: error.message });
  }
};

//Signup
exports.signUp = async (req, res) => {
  try {
    //data fetch from req body
    const {
      firstName,
      lastName,
      email,
      password,
      confirmPassword,
      accountType,
      contactNumber,
      otp,
    } = req.body;

    //validate karo
    if (
      !firstName ||
      !lastName ||
      !email ||
      !password ||
      !confirmPassword ||
      !otp
    ) {
      return res.status(403).json({
        success: false,
        message: "All fields are required",
      });
    }
    //2 password match karlo
    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Password and Confirm Password value does not match",
      });
    }
    //check user exist or not
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "User Already registered",
      });
    }

    //find most recent OTP stored for user
// .sort({ createdAt: -1 })
// The createdAt field stores the time when each OTP was created (usually added automatically via timestamps in your schema).
// Sorting by { createdAt: -1 } means sorting in descending order, i.e., newest first.
// .limit(1)
// Limits the result to only 1 document — the first one after sorting.
// Since we sorted by newest first, this gives the most recent OTP record for that user.
    const recentOtp = await OTP.findOne({ email })
      .sort({ createdAt: -1 })
      .limit(1);
    console.log(recentOtp);
    //Validate OTP
    if (!recentOtp) {
      return res.status(400).json({
        success: false,
        message: "OTP not Found",
      });
    } else if (otp !== recentOtp.otp) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP",
      });
    }

    //HASH password
    const hashedPassword = await bcrypt.hash(password, 10);
    //entry create in db
    //he update karne .. jevha user create hoil tevhach hi entry tayar vhayla havi...
    const profileDetails = await Profile.create({
      gender: null,
      dataOfBirth: null,
      about: null,
      contactNumber: null,
    });


    const user = await User.create({
      firstName,
      lastName,
      email,
      contactNumber,
      password: hashedPassword,
      accountType,
      additionalDetails: profileDetails._id,
      image: `https://api.dicebear.com/5.x/initials/svg?seed=${firstName} ${lastName}`,
    });

    //return res
    return res.status(200).json({
      success: true,
      message: "User is registered Successfully",
      user,
    });
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "User cannot be registed, Please try again",
    });
  }
};

//Login
exports.login = async (req, res) => {
  try {
    //get data from req body
    const { email, password } = req.body;
    //validation data
    if (!email || !password) {
      return res.status(403).json({
        success: false,
        message: "All fiels are required",
      });
    }

    //user check exits or not
    // The .populate() method in Mongoose is used to automatically replace a referenced field (an ObjectId) in a document with the actual document it refers to — kind of like a JOIN in SQL.
    // Mongoose will:
    // Find the user by email.
    // Look at the additionalDetails field.
    // Fetch the actual Profile document from the Profile collection that matches that ObjectId.
    // Replace the ObjectId with the complete Profile document.
    const user = await User.findOne({ email }).populate("additionalDetails");
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User not registered, Please sign up",
      });
    }
    //generate jwt token after password matching
    if (await bcrypt.compare(password, user.password)) {
      const payload = {
        email: user.email,
        id: user._id,
        accountType: user.accountType,
      };

      const token = jwt.sign(payload, process.env.JWT_SECRET, {
        expiresIn: "2h",
      });
      user.token = token;
      user.password = undefined;

      //generate cookie and send response
      const options = {
        expires: new Date(Date.now() + 3 * 24 * 60 * 60 * 100),
        httpOnly: true,
      };
      res.cookie("token", token, options).status(200).json({
        success: true,
        token,
        user,
        message: "Logged in Successfully",
      });
    } else {
      return res.status(401).json({
        success: false,
        message: "Password is Incorrect",
      });
    }
  } catch (error) {
    console.log(error);
    return res.status(500).json({
      success: false,
      message: "Login failure, Please try again..",
    });
  }
};



