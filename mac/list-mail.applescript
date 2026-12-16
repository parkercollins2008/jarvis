-- Lists recent inbox messages from Mail.app, read-only.
-- Usage: osascript list-mail.applescript <days> <unreadOnly true|false> <max>
on run argv
	set dayCount to (item 1 of argv) as integer
	set unreadOnly to (item 2 of argv) is "true"
	set maxCount to (item 3 of argv) as integer
	set cutoff to (current date) - (dayCount * days)
	set RS to character id 30
	set US to character id 31
	set out to ""
	set n to 0
	tell application "Mail"
		if unreadOnly then
			set msgs to (messages of inbox whose date received > cutoff and read status is false)
		else
			set msgs to (messages of inbox whose date received > cutoff)
		end if
		repeat with m in msgs
			set n to n + 1
			if n > maxCount then exit repeat
			set out to out & (id of m) & US & (sender of m) & US & (subject of m) & US & ((date received of m) as «class isot» as string) & US & (read status of m) & RS
		end repeat
	end tell
	return out
end run
