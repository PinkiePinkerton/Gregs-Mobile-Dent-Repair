/**
 * GREG'S MOBILE DENT REPAIR - LEAD ROUTER
 * 
 * Features:
 * - Logs all leads to Google Sheets with Arizona timestamp.
 * - Saves customer dent photos to Google Drive in a dedicated folder.
 * - Embeds clickable photo links in the Google Sheet.
 * - Triggers Make.com webhook with lead data and mobile-friendly HTML payload.
 */

// Make.com Custom Webhook for all lead notifications (emails/texts managed in Make.com)
const MAKE_EMAIL_WEBHOOK_URL = "https://hook.us1.make.com/sxu9gmcplvynend1ca4aec8h53pyamhj";

// Name of Google Drive folder for saving customer photos
const PHOTO_FOLDER_NAME = "Greg's Dent Repair - Customer Uploads";

function doPost(e) {
  try {
    var raw = e.postData.contents;
    var data = JSON.parse(raw);

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getActiveSheet();

    // 1. Ensure clean table headers exist on Row 1
    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        "Timestamp (AZ)",
        "Customer Name",
        "Phone Number",
        "Email",
        "Vehicle",
        "Dent Description",
        "Photo Uploads",
        "Status"
      ]);
      sheet.getRange(1, 1, 1, 8)
        .setFontWeight("bold")
        .setBackground("#322878")
        .setFontColor("#FFFFFF");
      sheet.setFrozenRows(1);
    }

    // 2. Process photo uploads into Google Drive & email attachments
    var photoLinks = [];
    var photoBlobs = [];
    if (data.photos && data.photos.length > 0) {
      var folder = getOrCreateFolder(PHOTO_FOLDER_NAME);
      for (var i = 0; i < data.photos.length; i++) {
        var photo = data.photos[i];
        if (photo.data) {
          try {
            var decoded = Utilities.base64Decode(photo.data);
            var safeCustomer = (data.name || "Customer").replace(/[^a-zA-Z0-9]/g, "_");
            var filename = safeCustomer + "_" + (photo.filename || ("photo_" + (i + 1) + ".jpg"));
            var blob = Utilities.newBlob(decoded, photo.mimeType || "image/jpeg", filename);
            photoBlobs.push(blob);
            var file = folder.createFile(blob);
            file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
            photoLinks.push(file.getUrl());
          } catch (fileErr) {
            console.error("Photo upload error:", fileErr);
          }
        }
      }
    }

    var photoLinksText = photoLinks.length > 0 ? photoLinks.join("\n") : "None attached";

    // 3. Append lead row to Google Sheet
    var rowData = [
      new Date().toLocaleString("en-US", { timeZone: "America/Phoenix" }),
      data.name || "Unknown",
      data.phone || "",
      data.email || "",
      data.vehicle || "",
      data.description || "",
      photoLinksText,
      "New Lead"
    ];
    sheet.appendRow(rowData);

    // 4. Trigger Make.com webhook (all notifications handled in Make.com)
    sendEmailNotification(data, photoLinks, photoBlobs);

    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    console.error("Webhook error:", err);
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function getOrCreateFolder(folderName) {
  var folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(folderName);
}

function sendEmailNotification(data, photoLinks, photoBlobs) {
  var customerName = data.name || "New Customer";
  var vehicle = data.vehicle || "Vehicle";
  var rawPhone = data.phone || "";
  var cleanPhone = rawPhone.replace(/[^0-9]/g, "");
  if (cleanPhone.length === 10) {
    cleanPhone = "1" + cleanPhone;
  }
  var phoneHref = cleanPhone ? "tel:+" + cleanPhone : "";

  var subject = "⚡ NEW ESTIMATE REQUEST: " + customerName + " (" + vehicle + ")";

  var photoHtml = "";
  if (photoLinks && photoLinks.length > 0) {
    photoHtml =
      '<div style="margin-top: 18px; padding-top: 14px; border-top: 1px solid #e2e8f0;">' +
        '<div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 8px;">Customer Photos</div>';
    for (var i = 0; i < photoLinks.length; i++) {
      photoHtml +=
        '<div style="margin-bottom: 8px;">' +
          '<a href="' + photoLinks[i] + '" target="_blank" style="display: inline-block; padding: 10px 14px; background-color: #322878; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 14px; font-weight: bold;">View Photo ' + (i + 1) + '</a>' +
        '</div>';
    }
    photoHtml += '</div>';
  } else {
    photoHtml = '<div style="margin-top: 16px; font-size: 13px; color: #64748b;"><em>No photos uploaded.</em></div>';
  }

  var htmlBody =
    '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>' +
    '<body style="margin: 0; padding: 10px; background-color: #f4f6f9; font-family: Arial, Helvetica, sans-serif; -webkit-text-size-adjust: 100%;">' +
      '<div style="width: 100%; max-width: 560px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-sizing: border-box;">' +
        '<div style="background-color: #322878; color: #ffffff; padding: 16px 18px; text-align: left;">' +
          '<div style="margin: 0; color: #FFA500; font-size: 18px; font-weight: bold; line-height: 1.3;">⚡ New Virtual Estimate Request</div>' +
          '<div style="margin-top: 4px; font-size: 13px; color: #e2e8f0;">Greg\'s Mobile Dent Repair</div>' +
        '</div>' +
        '<div style="padding: 18px; color: #1e293b; font-size: 15px; line-height: 1.45; word-break: break-word; overflow-wrap: anywhere;">' +
          '<div style="margin-bottom: 14px;">' +
            '<div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 3px;">Name</div>' +
            '<div style="font-size: 17px; font-weight: bold; color: #0f172a;">' + (data.name || "N/A") + '</div>' +
          '</div>' +
          '<div style="margin-bottom: 14px;">' +
            '<div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 3px;">Phone (Tap to Call/Text)</div>' +
            '<div style="font-size: 18px; font-weight: bold;">' +
              (cleanPhone ? '<a href="' + phoneHref + '" style="color: #0077FF; text-decoration: underline;">' + rawPhone + '</a>' : (rawPhone || "N/A")) +
            '</div>' +
          '</div>' +
          '<div style="margin-bottom: 14px;">' +
            '<div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 3px;">Email</div>' +
            '<div style="font-size: 15px; word-break: break-all;">' +
              (data.email ? '<a href="mailto:' + data.email + '" style="color: #0077FF; text-decoration: none;">' + data.email + '</a>' : "N/A") +
            '</div>' +
          '</div>' +
          '<div style="margin-bottom: 14px;">' +
            '<div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 3px;">Vehicle</div>' +
            '<div style="font-size: 16px; font-weight: bold; color: #322878;">' + (data.vehicle || "N/A") + '</div>' +
          '</div>' +
          '<div style="margin-bottom: 6px;">' +
            '<div style="font-size: 11px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; margin-bottom: 5px;">Dent Details</div>' +
            '<div style="padding: 12px; background-color: #f8fafc; border-radius: 6px; border: 1px solid #e2e8f0; font-size: 15px; color: #1e293b; white-space: pre-wrap;">' + (data.description || "N/A") + '</div>' +
          '</div>' +
          photoHtml +
        '</div>' +
      '</div>' +
    '</body></html>';

  var payload = {
    replyTo: data.email || "",
    subject: subject,
    htmlBody: htmlBody,
    customerName: customerName,
    phone: rawPhone,
    email: data.email || "",
    vehicle: vehicle,
    description: data.description || "",
    photoLinks: photoLinks || []
  };

  if (MAKE_EMAIL_WEBHOOK_URL) {
    try {
      var res = UrlFetchApp.fetch(MAKE_EMAIL_WEBHOOK_URL, {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      var code = res.getResponseCode();
      Logger.log("Make webhook HTTP " + code + ": " + res.getContentText());
      if (code < 200 || code >= 300) {
        console.error("Make webhook returned HTTP " + code + ": " + res.getContentText());
      }
    } catch (webhookErr) {
      Logger.log("Make webhook error: " + webhookErr);
      console.error("Make webhook dispatch error:", webhookErr);
    }
  }
}

/**
 * Run this once inside Apps Script if you ever need to authorize UrlFetchApp
 * or send a sample payload to Make.com.
 */
function testMakeWebhook() {
  sendEmailNotification({
    name: "Test Customer",
    phone: "(480) 555-0199",
    email: "test@example.com",
    vehicle: "2023 Ford F-150",
    description: "Small door ding on driver side rear door."
  }, ["https://drive.google.com/file/d/example/view"], []);
}
