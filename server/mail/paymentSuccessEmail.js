// mail/templates/paymentSuccessEmail.js

exports.paymentSuccessEmail = (
  fullName,
  amount,
  orderId,
  paymentId
) => {
  return `
  <!DOCTYPE html>
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <title>Payment Confirmation</title>
      <style>
        body {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          background-color: #0f172a;
          color: #e2e8f0;
          margin: 0;
          padding: 0;
        }
        .container {
          background: #1e293b;
          margin: 40px auto;
          padding: 25px 30px;
          max-width: 600px;
          border-radius: 12px;
          box-shadow: 0 4px 20px rgba(0,0,0,0.5);
        }
        h2 {
          color: #38bdf8;
          text-align: center;
          margin-bottom: 10px;
        }
        p {
          color: #cbd5e1;
          line-height: 1.7;
          font-size: 15px;
        }
        .details {
          background-color: #334155;
          padding: 15px 18px;
          border-radius: 10px;
          margin: 20px 0;
        }
        .details p {
          margin: 8px 0;
          font-weight: 500;
          color: #f1f5f9;
        }
        .footer {
          text-align: center;
          margin-top: 25px;
          color: #94a3b8;
          font-size: 13px;
        }
        .highlight {
          color: #38bdf8;
          font-weight: 600;
        }
        a {
          color: #38bdf8;
          text-decoration: none;
        }
        a:hover {
          text-decoration: underline;
        }
        @media (prefers-color-scheme: light) {
          body {
            background-color: #f4f7fb;
            color: #333;
          }
          .container {
            background: #ffffff;
            box-shadow: 0 4px 10px rgba(0,0,0,0.08);
          }
          h2 {
            color: #2b6cb0;
          }
          .details {
            background-color: #f0f4f9;
          }
          .details p {
            color: #333;
          }
          .footer {
            color: #555;
          }
          .highlight {
            color: #2b6cb0;
          }
        }
      </style>
    </head>
    <body>
      <div class="container">
        <h2>Payment Successful 🎉</h2>
        <p>Dear <span class="highlight">${fullName}</span>,</p>
        <p>
          We’re happy to confirm that your payment has been successfully processed.
          Thank you for choosing <strong>StudyMart</strong> and supporting our mission to make learning accessible for everyone.
        </p>

        <div class="details">
          <p><strong>Amount Paid:</strong> ₹${amount}</p>
          <p><strong>Order ID:</strong> ${orderId}</p>
          <p><strong>Payment ID:</strong> ${paymentId}</p>
        </div>

        <p>
          You can now access your enrolled course(s) from your
          <a href="https://studymart.com/dashboard" target="_blank">dashboard</a>.  
          If you have any questions, reach out to our support team anytime.
        </p>

        <div class="footer">
          <p>Warm regards,<br><strong>Team StudyMart</strong></p>
          <p>Thank you for learning with us 💙</p>
        </div>
      </div>
    </body>
  </html>
  `;
};
