-- Reads Apple Notes (read-only). Usage:
--   osascript notes.applescript search <text>   -> id<US>title<US>modified, up to 15
--   osascript notes.applescript read <id>       -> title, then the note body (HTML)
on run argv
	set cmd to item 1 of argv
	set arg to item 2 of argv
	set US to (ASCII character 31)
	tell application "Notes"
		if cmd is "search" then
			set out to ""
			set found to (every note whose name contains arg or plaintext contains arg)
			set n to 0
			repeat with nt in found
				set n to n + 1
				if n > 15 then exit repeat
				set out to out & (id of nt) & US & (name of nt) & US & ((modification date of nt) as «class isot» as string) & linefeed
			end repeat
			return out
		else if cmd is "read" then
			set nt to note id arg
			return (name of nt) & linefeed & (body of nt)
		end if
	end tell
end run
