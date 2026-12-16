-- Prints one inbox message from Mail.app by id, read-only. Usage: osascript read-mail.applescript <id>
on run argv
	set messageId to (item 1 of argv) as integer
	tell application "Mail"
		set m to first message of inbox whose id is messageId
		return "From: " & (sender of m) & linefeed & "Subject: " & (subject of m) & linefeed & "Date: " & ((date received of m) as string) & linefeed & linefeed & (content of m)
	end tell
end run
