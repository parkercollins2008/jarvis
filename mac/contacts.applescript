-- Looks up people in Contacts (read-only). Usage: osascript contacts.applescript <name>
-- Prints one line per person: name<US>emails<US>phones (multiple values joined with ", ").
on joinList(xs)
	set AppleScript's text item delimiters to ", "
	set s to xs as text
	set AppleScript's text item delimiters to ""
	return s
end joinList

on run argv
	set q to item 1 of argv
	set out to ""
	set US to (ASCII character 31)
	tell application "Contacts"
		set ppl to (every person whose name contains q or nickname contains q)
		set n to 0
		repeat with p in ppl
			set n to n + 1
			if n > 8 then exit repeat
			set em to {}
			repeat with e in emails of p
				set end of em to ((label of e) & " " & (value of e))
			end repeat
			set ph to {}
			repeat with t in phones of p
				set end of ph to ((label of t) & " " & (value of t))
			end repeat
			set out to out & (name of p) & US & my joinList(em) & US & my joinList(ph) & linefeed
		end repeat
	end tell
	return out
end run
