-- Lists incomplete reminders (read-only). Usage: osascript reminders-read.applescript [list name]
-- Prints: list<US>name<US>due date or ""
on run argv
	set wanted to ""
	if (count of argv) > 0 then set wanted to item 1 of argv
	set US to (ASCII character 31)
	set out to ""
	tell application "Reminders"
		if wanted is "" then
			set ls to every list
		else
			set ls to (every list whose name contains wanted)
		end if
		repeat with l in ls
			set rs to (every reminder of l whose completed is false)
			repeat with r in rs
				set d to ""
				try
					set dd to due date of r
					if dd is not missing value then set d to (dd as «class isot» as string)
				end try
				set out to out & (name of l) & US & (name of r) & US & d & linefeed
			end repeat
		end repeat
	end tell
	return out
end run
