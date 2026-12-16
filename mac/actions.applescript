-- Carries out one action Jarvis proposed and the user confirmed.
-- Usage: osascript actions.applescript <kind> <args...>
--   event    <title> <startY> <startM> <startD> <startHour> <startMin> <durationMin> <location> <notes> <calendar name or "">
--   reminder <title> <notes> <hasDue 0|1> <Y> <M> <D> <hour> <min> <list name or "">
--   draft    <to> <subject> <body>        (opens a Mail draft window; never sends)
--   note     <title> <body>               (new note in Apple Notes' default folder)

on makeDate(y, m, d, hh, mm)
	set dt to current date
	set day of dt to 1
	set year of dt to (y as integer)
	set month of dt to (m as integer)
	set day of dt to (d as integer)
	set hours of dt to (hh as integer)
	set minutes of dt to (mm as integer)
	set seconds of dt to 0
	return dt
end makeDate

on replaceText(s, f, r)
	set AppleScript's text item delimiters to f
	set parts to text items of s
	set AppleScript's text item delimiters to r
	set s to parts as text
	set AppleScript's text item delimiters to ""
	return s
end replaceText

on esc(s)
	return my replaceText(my replaceText(my replaceText(s, "&", "&amp;"), "<", "&lt;"), ">", "&gt;")
end esc

on run argv
	set kind to item 1 of argv

	if kind is "event" then
		set startDate to my makeDate(item 3 of argv, item 4 of argv, item 5 of argv, item 6 of argv, item 7 of argv)
		set endDate to startDate + ((item 8 of argv) as integer) * minutes
		set calName to item 11 of argv
		tell application "Calendar"
			if calName is "" then
				set cal to first calendar whose writable is true
			else
				set cal to first calendar whose name is calName
			end if
			tell cal to make new event with properties {summary:(item 2 of argv), start date:startDate, end date:endDate, location:(item 9 of argv), description:(item 10 of argv)}
			return "Added to calendar " & (name of cal)
		end tell
	end if

	if kind is "reminder" then
		set listName to item 10 of argv
		tell application "Reminders"
			if listName is "" then
				set l to default list
			else
				set l to first list whose name is listName
			end if
			if (item 4 of argv) is "1" then
				set dueDate to my makeDate(item 5 of argv, item 6 of argv, item 7 of argv, item 8 of argv, item 9 of argv)
				make new reminder at end of l with properties {name:(item 2 of argv), body:(item 3 of argv), due date:dueDate, remind me date:dueDate}
			else
				make new reminder at end of l with properties {name:(item 2 of argv), body:(item 3 of argv)}
			end if
			return "Added to Reminders list " & (name of l)
		end tell
	end if

	if kind is "note" then
		-- Notes stores HTML: escape the text and keep line breaks.
		set bodyText to item 3 of argv
		set html to "<div><h1>" & my esc(item 2 of argv) & "</h1></div>"
		repeat with para in paragraphs of bodyText
			set html to html & "<div>" & my esc(para as text) & "</div>"
		end repeat
		tell application "Notes"
			make new note with properties {body:html}
		end tell
		return "Added to Notes"
	end if

	if kind is "draft" then
		tell application "Mail"
			set m to make new outgoing message with properties {subject:(item 3 of argv), content:(item 4 of argv), visible:true}
			tell m to make new to recipient at end of to recipients with properties {address:(item 2 of argv)}
			activate
		end tell
		return "Opened a draft in Mail (not sent)"
	end if

	error "unknown action " & kind
end run
