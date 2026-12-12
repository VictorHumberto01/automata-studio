// The desktop app starts here; on Android the system calls `run` (see lib.rs)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    automata_studio_lib::run()
}
